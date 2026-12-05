import { useCallback, useEffect, useRef, useState } from 'react'
import {
  applyActionCode,
  createUserWithEmailAndPassword,
  getIdTokenResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from '@firebase/auth'
import { apiRequest, publicApiRequest } from './lib/api'
import { getAuthContinueUrl } from './lib/authContinueUrl'
import { getCurrentPosition } from './lib/geolocation'
import { getIdentityPlatformErrorMessage, identityPlatformAuth, isIdentityPlatformConfigured } from './lib/identityPlatform'
import { paletteOptions } from './lib/themePalettes'
import MedicineLabelInformation from './MedicineLabelInformation'
import { clearDevAuthSession, devAuthEnabled, getDevAuthUser, isDevAuthUser, startDevAuthSession } from './lib/devAuth'
import GoogleLocationPicker from './GoogleLocationPicker'
import './Storefront.css'

const privacyNoticeVersion = '2026-11-09-v1'
const inboxRefreshIntervalMs = 5 * 60 * 1000

function isLocationPermissionDenied(error) {
  return error?.code === 1
    || error?.code === 'OS-PLUG-GLOC-0003'
    || error?.code === error?.PERMISSION_DENIED
}

function isLocationTimeout(error) {
  return error?.code === 3
    || error?.code === 'OS-PLUG-GLOC-0010'
    || error?.code === error?.TIMEOUT
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character])
}

function downloadInvoice(order) {
  if (!order.bill) return
  const bill = order.bill
  const rows = bill.items.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${item.quantity}</td><td>₹${escapeHtml(item.unit_price)}</td><td>₹${escapeHtml(item.amount)}</td></tr>`).join('')
  const documentText = `<!doctype html><html><meta charset="utf-8"><title>Invoice ${order.id}</title><body><h1>Electronic bill · Request #${order.id}</h1><h2>${escapeHtml(bill.store.name)}</h2><p>${escapeHtml(bill.store.address)}<br>${escapeHtml(bill.store.region)}<br>${escapeHtml(bill.store.phone)} · ${escapeHtml(bill.store.email)}</p><p>Customer: ${escapeHtml(order.customer_name)} · ${escapeHtml(order.customer_email)}<br>Delivery address: ${escapeHtml(order.delivery_address)}</p><table border="1" cellpadding="8" cellspacing="0"><thead><tr><th>Medicine</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table><p>Subtotal: ₹${escapeHtml(bill.subtotal)}<br>Delivery: ₹${escapeHtml(bill.delivery_fee)}<br>Tax: ₹${escapeHtml(bill.tax_amount)}<br><strong>Total: ₹${escapeHtml(bill.total)}</strong></p><h3>Payment details</h3><p>${escapeHtml(bill.payment_details).replace(/\n/g, '<br>')}</p><p>${escapeHtml(bill.payment_note)}</p><small>Issued ${escapeHtml(new Date(bill.issued_at).toLocaleString('en-IN'))}. Prescription medicines require pharmacist approval.</small></body></html>`
  const url = URL.createObjectURL(new Blob([documentText], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `medicine-store-invoice-${order.id}.html`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function loadCatalog(query = '', region = '', aiAssist = false) {
  const body = {
    query: query.trim(),
    region: region.trim(),
    ai_assist: aiAssist,
  }
  if (aiAssist) {
    const result = await apiRequest('/api/public/catalog', { method: 'POST', body })
    if (!Array.isArray(result)) throw new Error('Medicine search returned an invalid catalog. Please try again.')
    return result
  }
  const response = await fetch('/api/public/catalog', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const contentType = response.headers.get('content-type') || ''
  let result
  if (contentType.includes('application/json')) {
    try {
      result = await response.json()
    } catch {
      throw new Error(`Medicine search returned an invalid response (HTTP ${response.status}). Please try again.`)
    }
  } else if (!response.ok) {
    throw new Error(`Medicine search is temporarily unavailable (HTTP ${response.status}). Please try again shortly.`)
  } else {
    throw new Error('Medicine search returned an unexpected response. Please refresh and try again.')
  }
  if (!response.ok) throw new Error(result?.detail || 'Could not load the medicine catalog.')
  if (!Array.isArray(result)) throw new Error('Medicine search returned an invalid catalog. Please try again.')
  return result
}

async function loadNearbyCatalog(query, location, aiAssist) {
  const result = await publicApiRequest('/api/public/catalog/nearby', {
    method: 'POST',
    body: {
      query: query.trim(),
      latitude: location.latitude,
      longitude: location.longitude,
      ai_assist: aiAssist,
    },
  })
  if (!Array.isArray(result)) throw new Error('Nearby pharmacy search returned an invalid catalog. Please try again.')
  return result
}

async function loadMedicineSuggestions(query, region, location, signal) {
  const body = { query: query.trim() }
  if (location) {
    body.latitude = location.latitude
    body.longitude = location.longitude
  } else {
    body.region = region.trim()
  }
  const result = await publicApiRequest('/api/public/catalog/suggestions', {
    method: 'POST',
    body,
    signal,
  })
  if (
    !Array.isArray(result?.suggestions)
    || result.suggestions.some((suggestion) => typeof suggestion !== 'string')
    || (result.correction !== null && typeof result.correction !== 'string')
  ) {
    throw new Error('Medicine suggestions returned an invalid response. You can still search the name you entered.')
  }
  return result
}

function medicineSuggestionKey(query, region, nearbyMode, nearbyLocation) {
  const locationKey = nearbyMode && nearbyLocation
    ? `nearby:${nearbyLocation.latitude}:${nearbyLocation.longitude}`
    : `region:${region.trim().toLocaleLowerCase()}`
  return `${locationKey}:${query.trim().toLocaleLowerCase()}`
}

function isDemoStore(store) {
  return store.name?.startsWith('DEMO ONLY -')
    || store.address?.startsWith('DEMO ONLY -')
    || store.medicines?.some((medicine) => medicine.name?.startsWith('DEMO -'))
}

function CustomerThemeControls({ theme, palette, paletteOpen, paletteRef, onToggleTheme, onTogglePalette, onChoosePalette }) {
  return <>
    <button
      type="button"
      className="storefront-button secondary storefront-theme-toggle"
      aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      onClick={onToggleTheme}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        {theme === 'light'
          ? <path d="M20.2 15.8A8.5 8.5 0 0 1 8.2 3.8 8.5 8.5 0 1 0 20.2 15.8Z" />
          : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>}
      </svg>
      <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
    </button>
    <div className="storefront-palette-wrap" ref={paletteRef}>
      <button
        type="button"
        className="storefront-button secondary storefront-palette-toggle"
        aria-label="Choose color palette"
        aria-expanded={paletteOpen}
        title="Choose color palette"
        onClick={onTogglePalette}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M12 3a9 9 0 1 0 0 18h1.3a1.7 1.7 0 0 0 1.2-2.9 1.4 1.4 0 0 1 1-2.4h1.1A4.4 4.4 0 0 0 21 11.3C21 6.7 17 3 12 3Z" />
          <circle cx="7.5" cy="11.5" r="1" /><circle cx="10" cy="7.5" r="1" /><circle cx="14.5" cy="7.5" r="1" />
        </svg>
        <span>Themes</span>
      </button>
      {paletteOpen && <div className="storefront-palette-menu">
        <strong>Customer colors</strong>
        <span>Choose an accent palette</span>
        {paletteOptions.map(([value, label, color]) => <button
          key={value}
          type="button"
          className={palette === value ? 'selected' : ''}
          aria-pressed={palette === value}
          onClick={() => onChoosePalette(value)}
        >
          <i style={{ background: color }} />{label}{palette === value && <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" /></svg>}
        </button>)}
      </div>}
    </div>
  </>
}

export function CustomerStorefront() {
  const [catalog, setCatalog] = useState([])
  const [query, setQuery] = useState('')
  const [suggestionData, setSuggestionData] = useState(null)
  const [suggestionFailure, setSuggestionFailure] = useState(null)
  const [catalogQuery, setCatalogQuery] = useState('')
  const [region, setRegion] = useState('')
  const [catalogRegion, setCatalogRegion] = useState('')
  const [locationSelected, setLocationSelected] = useState(false)
  const [locationLabel, setLocationLabel] = useState('')
  const [showMap, setShowMap] = useState(false)
  const [nearbyMode, setNearbyMode] = useState(false)
  const [catalogNearby, setCatalogNearby] = useState(false)
  const [nearbyLocation, setNearbyLocation] = useState(null)
  const [catalogLocation, setCatalogLocation] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [account, setAccount] = useState(() => {
    const user = getDevAuthUser()
    return user?.devRole === 'customer' ? user : null
  })
  const [theme, setTheme] = useState(() => localStorage.getItem('vm-theme') === 'dark' ? 'dark' : 'light')
  const [palette, setPalette] = useState(() => {
    const savedPalette = localStorage.getItem('vm-palette')
    return paletteOptions.some(([value]) => value === savedPalette) ? savedPalette : 'sage'
  })
  const [paletteOpen, setPaletteOpen] = useState(false)
  const paletteRef = useRef(null)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [authMode, setAuthMode] = useState('sign-in')
  const [resetMode, setResetMode] = useState(false)
  const [orders, setOrders] = useState([])
  const [cart, setCart] = useState({})
  const [cartStore, setCartStore] = useState('')
  const [chatStore, setChatStore] = useState('')
  const [chatMessages, setChatMessages] = useState([])
  const [chatThreadId, setChatThreadId] = useState('')
  const [chatOpen, setChatOpen] = useState(false)
  const [chatDraft, setChatDraft] = useState('')
  const [aiAssist, setAiAssist] = useState(false)
  const [sourcingStore, setSourcingStore] = useState('')
  const [sourcingOpen, setSourcingOpen] = useState(false)
  const [sourcingImage, setSourcingImage] = useState('')
  const [sourcingImageName, setSourcingImageName] = useState('')
  const [capturingScreen, setCapturingScreen] = useState(false)
  const orderRefreshController = useRef(null)
  const orderRefreshLastAt = useRef(0)

  async function refreshCustomerOrders(automatic = false) {
    if (orderRefreshController.current || (automatic && Date.now() - orderRefreshLastAt.current < 10_000)) return
    const controller = new AbortController()
    orderRefreshController.current = controller
    orderRefreshLastAt.current = Date.now()
    try {
      setOrders(await apiRequest('/api/customer/orders', { signal: controller.signal }))
    } catch (cause) {
      if (cause?.name !== 'AbortError') setError(cause instanceof Error ? cause.message : 'Could not refresh customer order status.')
    } finally {
      if (orderRefreshController.current === controller) orderRefreshController.current = null
    }
  }

  useEffect(() => {
    localStorage.setItem('vm-theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('vm-palette', palette)
  }, [palette])

  useEffect(() => {
    if (!paletteOpen) return undefined

    function dismissOutside(event) {
      if (!paletteRef.current?.contains(event.target)) setPaletteOpen(false)
    }

    function dismissOnEscape(event) {
      if (event.key === 'Escape') setPaletteOpen(false)
    }

    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnEscape)
    }
  }, [paletteOpen])

  useEffect(() => {
    let active = true
    const url = new URL(window.location.href)
    const actionCode = url.searchParams.get('oobCode')
    if (identityPlatformAuth && url.searchParams.get('mode') === 'verifyEmail' && actionCode) {
      applyActionCode(identityPlatformAuth, actionCode)
        .then(() => { if (active) setMessage('Email verified. Sign in here to activate your customer account.') })
        .catch(() => { if (active) setError('This verification link is invalid or expired. Request a new one.') })
        .finally(() => {
          url.search = ''
          url.hash = ''
          window.history.replaceState({}, document.title, `${url.pathname}${url.hash}`)
        })
    }
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!account) return undefined
    const refreshOrders = () => {
      if (document.visibilityState === 'visible') void refreshCustomerOrders(true)
    }

    const timer = window.setInterval(() => { void refreshOrders() }, inboxRefreshIntervalMs)
    window.addEventListener('focus', refreshOrders)
    document.addEventListener('visibilitychange', refreshOrders)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshOrders)
      document.removeEventListener('visibilitychange', refreshOrders)
      orderRefreshController.current?.abort()
      orderRefreshController.current = null
    }
  }, [account])

  useEffect(() => {
    let active = true
    const devUser = getDevAuthUser()
    if (devUser?.devRole === 'customer') {
      void apiRequest('/api/customer/orders')
        .then((ownOrders) => { if (active) setOrders(ownOrders) })
        .catch((cause) => { if (active) setError(cause.message) })
    } else if (devUser?.devRole === 'owner') {
      window.location.replace('/')
      return () => { active = false }
    }

    if (!identityPlatformAuth) return () => { active = false }
    const unsubscribe = onAuthStateChanged(identityPlatformAuth, async (user) => {
      if (getDevAuthUser()) return
      if (!user || !user.emailVerified) {
        setAccount(null)
        if (user && !user.emailVerified) setMessage('Verify your email address before using customer ordering.')
        return
      }
      try {
        const token = await getIdTokenResult(user, true)
        if (token.claims.store_role === 'customer') {
          setAccount(user)
          setError('')
          const ownOrders = await apiRequest('/api/customer/orders')
          setOrders(ownOrders)
        } else {
          setAccount(null)
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not verify the customer session.')
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const searchTerm = query.trim()
    if (
      !locationSelected
      || searchTerm.length < 2
      || (nearbyMode && !nearbyLocation)
      || (!nearbyMode && region.trim().length < 2)
    ) return undefined

    const controller = new AbortController()
    const key = medicineSuggestionKey(searchTerm, region, nearbyMode, nearbyLocation)
    const timer = window.setTimeout(() => {
      void loadMedicineSuggestions(
        searchTerm,
        region,
        nearbyMode ? nearbyLocation : null,
        controller.signal,
      ).then((result) => {
        if (controller.signal.aborted) return
        setSuggestionData({ key, ...result })
        setSuggestionFailure(null)
      }).catch((cause) => {
        if (controller.signal.aborted || cause.name === 'AbortError') return
        setSuggestionFailure({
          key,
          message: cause instanceof Error ? cause.message : 'Medicine suggestions could not be loaded.',
        })
      })
    }, 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [locationSelected, nearbyLocation, nearbyMode, query, region])

  useEffect(() => {
    if (!chatStore && catalog.length) setChatStore(catalog[0].id)
  }, [catalog, chatStore])

  useEffect(() => {
    if (!account || !chatStore) {
      setChatMessages([])
      setChatThreadId('')
      return
    }
    let active = true
    const refresh = async () => {
      try {
        const result = await apiRequest(`/api/customer/chat?store_id=${encodeURIComponent(chatStore)}`)
        if (active) {
          setChatMessages(result)
          setChatThreadId(result.at(-1)?.thread_id || '')
        }
      } catch (cause) {
        if (active) setError(cause.message)
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [account, chatStore])

  function clearCatalogResults() {
    setCatalog([])
    setCatalogQuery('')
    setCatalogRegion('')
    setCatalogNearby(false)
    setCatalogLocation(null)
    setCart({})
    setCartStore('')
  }

  function clearMedicineResults() {
    setCatalog((current) => current.map((store) => ({ ...store, medicines: [] })))
    setCatalogQuery('')
    setCart({})
    setCartStore('')
    setError('')
  }

  async function loadStoreDirectory(regionName, location = null) {
    const nearby = Boolean(location)
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const stores = nearby
        ? await loadNearbyCatalog('', location, false)
        : await loadCatalog('', regionName)
      setCatalog(stores)
      setCatalogQuery('')
      setCatalogRegion(regionName)
      setCatalogNearby(nearby)
      setCatalogLocation(location)
      setCart({})
      setCartStore('')
      setMessage(stores.length
        ? `${stores.length} participating ${stores.length === 1 ? 'pharmacy' : 'pharmacies'} found. Search a medicine above to check availability.`
        : nearby
          ? 'No participating pharmacies with registered locations were found within 25 km.'
          : `No participating pharmacies are registered in ${regionName}.`)
    } catch (cause) {
      setCatalog([])
      setCatalogQuery('')
      setCatalogRegion(regionName)
      setCatalogNearby(nearby)
      setCatalogLocation(location)
      setError(cause instanceof Error ? cause.message : 'Could not load pharmacies in this location.')
    } finally {
      setBusy(false)
    }
  }

  async function search(event) {
    event.preventDefault()
    if (!locationSelected) {
      setError('Choose your current location, select a map location, or enter a city/locality first.')
      return
    }
    if (nearbyMode) {
      if (!nearbyLocation) {
        setError('Choose a location on the map or use your current location before searching nearby.')
        return
      }
      await searchNearby(nearbyLocation)
      return
    }
    const regionName = region.trim()
    if (regionName.length < 2) {
      setError('Enter a city or locality to find participating pharmacies.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const stores = await loadCatalog(query, regionName, aiAssist && Boolean(account))
      setCatalog(stores)
      if (catalogNearby || regionName.toLocaleLowerCase() !== catalogRegion.toLocaleLowerCase() || query.trim() !== catalogQuery) {
        setCart({})
        setCartStore('')
      }
      setCatalogNearby(false)
      setCatalogLocation(null)
      setCatalogRegion(regionName)
      setCatalogQuery(query.trim())
      if (!stores.length) setMessage(`No participating pharmacies are registered in ${regionName}. Try another nearby area.`)
      else setMessage('')
    } catch (cause) {
      setCatalog((current) => current.map((store) => ({ ...store, medicines: [] })))
      setCatalogQuery(query.trim())
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  async function searchNearby(location) {
    setBusy(true)
    setError('')
    try {
      const stores = await loadNearbyCatalog(query, location, aiAssist && Boolean(account))
      const locationChanged = !catalogLocation
        || Math.abs(catalogLocation.latitude - location.latitude) > 0.0001
        || Math.abs(catalogLocation.longitude - location.longitude) > 0.0001
      if (!catalogNearby || locationChanged || query.trim() !== catalogQuery) {
        setCart({})
        setCartStore('')
      }
      setCatalog(stores)
      setCatalogNearby(true)
      setCatalogLocation(location)
      setCatalogRegion('')
      setCatalogQuery(query.trim())
      if (!stores.length) setMessage('No participating pharmacies with registered coordinates were found within 25 km. Try another location or search by city/locality.')
      else setMessage('Showing pharmacies within 25 km, sorted by distance.')
    } catch (cause) {
      setCatalog((current) => current.map((store) => ({ ...store, medicines: [] })))
      setCatalogQuery(query.trim())
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  function useCurrentLocation() {
    setBusy(true)
    setError('')
    void getCurrentPosition({ enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 })
      .then((position) => {
        const location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }
        clearCatalogResults()
        setLocationSelected(true)
        setLocationLabel('Current location')
        setNearbyMode(true)
        setNearbyLocation(location)
        setShowMap(true)
        void loadStoreDirectory('', location)
      })
      .catch((cause) => {
        setBusy(false)
        setError(isLocationPermissionDenied(cause)
          ? 'Location permission was denied. Select a map location or search by city/locality instead.'
          : isLocationTimeout(cause)
            ? 'Could not get your location in time. Try again, select a map location, or search by city/locality.'
            : cause instanceof Error && cause.message.includes('not supported')
              ? 'Location access is not supported by this browser. Select a map location or search by city/locality.'
              : 'Could not get your location. Select a map location or search by city/locality.')
      })
  }

  async function chooseArea(event) {
    event.preventDefault()
    const selectedRegion = region.trim()
    if (selectedRegion.length < 2) {
      setError('Enter a city or locality name.')
      return
    }
    setLocationSelected(true)
    setLocationLabel(selectedRegion)
    setNearbyMode(false)
    setNearbyLocation(null)
    setShowMap(false)
    clearCatalogResults()
    await loadStoreDirectory(selectedRegion)
  }

  function browseLocalDemo() {
    const demoRegion = 'Hyderabad'
    setRegion(demoRegion)
    setLocationSelected(true)
    setLocationLabel(demoRegion)
    setNearbyMode(false)
    setNearbyLocation(null)
    setShowMap(false)
    clearCatalogResults()
    void loadStoreDirectory(demoRegion)
  }

  function chooseMapLocation(location) {
    clearCatalogResults()
    setLocationSelected(true)
    setLocationLabel(location.label)
    setRegion('')
    setNearbyMode(true)
    setNearbyLocation({ latitude: location.latitude, longitude: location.longitude })
    setShowMap(true)
    void loadStoreDirectory('', { latitude: location.latitude, longitude: location.longitude })
  }

  function changeLocation() {
    clearCatalogResults()
    setLocationSelected(false)
    setLocationLabel('')
    setNearbyMode(false)
    setNearbyLocation(null)
    setShowMap(false)
    setMessage('Choose your current location, select a map location, or search by city/locality.')
    setError('')
  }

  async function captureSearchScreenshot() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Screen capture is not supported by this browser. Upload a saved screenshot instead.')
      return
    }
    setCapturingScreen(true)
    setError('')
    let stream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      const video = document.createElement('video')
      video.srcObject = stream
      await new Promise((resolve, reject) => {
        video.addEventListener('loadedmetadata', resolve, { once: true })
        video.addEventListener('error', () => reject(new Error('Could not read the selected screen.')), { once: true })
        video.play().catch(reject)
      })
      if (!video.videoWidth || !video.videoHeight) throw new Error('The selected screen is not ready. Try capturing it again.')
      const scale = Math.min(1, 1600 / video.videoWidth, 1200 / video.videoHeight)
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not capture the selected screen. Upload a screenshot instead.')
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      setSourcingImage(canvas.toDataURL('image/jpeg', 0.75))
      setSourcingImageName('Captured web-search screen')
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'NotAllowedError'
        ? 'Screen sharing was cancelled. You can upload a saved screenshot instead.'
        : cause instanceof Error ? cause.message : 'Could not capture the selected screen.')
    } finally {
      stream?.getTracks().forEach((track) => track.stop())
      setCapturingScreen(false)
    }
  }

  function chooseSourcingScreenshot(event) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2_000_000) {
      setError('Choose a PNG, JPEG, or WebP screenshot smaller than 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setError('Could not read the selected screenshot.')
        return
      }
      setSourcingImage(reader.result)
      setSourcingImageName(file.name)
      setError('')
    }
    reader.onerror = () => setError('Could not read the selected screenshot.')
    reader.readAsDataURL(file)
  }

  async function submitSourcingRequest(event) {
    event.preventDefault()
    if (!account || !sourcingStore || !sourcingImage) {
      setError('Sign in and attach a screenshot before sending the sourcing request.')
      return
    }
    const form = new FormData(event.currentTarget)
    const selectedStore = catalog.find((store) => store.id === sourcingStore)
    if (!selectedStore) {
      setError('Select a pharmacy from the current search results before sending the request.')
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await apiRequest('/api/public/sourcing-requests', {
        method: 'POST',
        body: {
          store_id: sourcingStore,
          region: selectedStore.region,
          customer_name: form.get('sourcing_name'),
          customer_phone: form.get('sourcing_phone'),
          delivery_address: form.get('sourcing_address'),
          medicine_name: form.get('sourcing_medicine'),
          quantity: Number(form.get('sourcing_quantity')),
          screenshot_data: sourcingImage,
          privacy_notice_accepted: form.get('sourcing_privacy_notice') === 'on',
        },
      })
      setSourcingOpen(false)
      setSourcingImage('')
      setSourcingImageName('')
      setOrders(await apiRequest('/api/customer/orders'))
      setMessage(`${result.message} Store email notification: ${result.notification_status}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sourcing request could not be submitted.')
    } finally {
      setBusy(false)
    }
  }

  async function authenticate(event) {
    event.preventDefault()
    if (!identityPlatformAuth || busy) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '').trim()
    const password = String(form.get('password') || '')
    const displayName = String(form.get('display_name') || '').trim()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (resetMode) {
        await sendPasswordResetEmail(identityPlatformAuth, email, { url: getAuthContinueUrl('/') })
        setMessage('If this account exists, a password reset email has been sent.')
      } else if (authMode === 'sign-up') {
        const credential = await createUserWithEmailAndPassword(identityPlatformAuth, email, password)
        await updateProfile(credential.user, { displayName })
        await sendEmailVerification(credential.user, { url: getAuthContinueUrl('/shop') })
        await signOut(identityPlatformAuth)
        setMessage('Check your email and verify the address, then sign in here to activate your customer account.')
        setAuthMode('sign-in')
        return
      }
      const credential = await signInWithEmailAndPassword(identityPlatformAuth, email, password)
      if (!credential.user.emailVerified) {
        await signOut(identityPlatformAuth)
        throw new Error('Verify your email address before continuing.')
      }
      const result = await getIdTokenResult(credential.user, true)
      if (result.claims.store_role !== 'customer') {
        await apiRequest('/api/customer/activate', { method: 'POST' })
        await signOut(identityPlatformAuth)
        setMessage('Customer access enabled. Sign in again to continue.')
      }
    } catch (cause) {
      setError(getIdentityPlatformErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function addToCart(storeId, medicineId) {
    if (cartStore !== storeId) {
      setError('Select this pharmacy before adding a medicine. Your cart contains items from only one pharmacy at a time.')
      return
    }
    setCartStore(storeId)
    setCart((current) => ({ ...current, [medicineId]: (current[medicineId] || 0) + 1 }))
  }

  function chooseStore(storeId) {
    if (cartStore && cartStore !== storeId && Object.keys(cart).length) {
      if (!window.confirm('Switch to this pharmacy? Your current cart will be cleared.')) return
      setCart({})
    }
    setCartStore(storeId)
    setSourcingStore(storeId)
    setMessage('')
  }

  function openSourcingRequest(storeId, medicineName = query.trim()) {
    const switchingStore = cartStore && cartStore !== storeId
    if (switchingStore && Object.keys(cart).length) {
      if (!window.confirm('Switch to this pharmacy? Your current cart will be cleared.')) return
    }
    if (switchingStore) setCart({})
    setCartStore(storeId)
    setSourcingStore(storeId)
    setQuery(medicineName)
    setSourcingOpen(true)
  }

  async function submitOrder(event) {
    event.preventDefault()
    if (!account || !cartStore || !Object.keys(cart).length) return
    const selectedStore = catalog.find((store) => store.id === cartStore)
    if (!selectedStore) {
      setError('Search again and select a pharmacy before submitting your request.')
      return
    }
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await apiRequest('/api/public/orders', {
        method: 'POST',
        body: {
          store_id: cartStore,
          region: selectedStore.region,
          customer_name: form.get('name'),
          customer_phone: form.get('phone'),
          delivery_address: form.get('address'),
          privacy_notice_accepted: form.get('privacy_notice') === 'on',
          items: Object.entries(cart).map(([medicine_id, quantity]) => ({ medicine_id: Number(medicine_id), quantity })),
        },
      })
      setCart({})
      const ownOrders = await apiRequest('/api/customer/orders')
      setOrders(ownOrders)
      setMessage(`${result.message} Store email notification: ${result.notification_status}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Order request could not be submitted.')
    } finally {
      setBusy(false)
    }
  }

  async function sendChat(event) {
    event.preventDefault()
    if (!chatStore || !account) return
    const body = chatDraft.trim()
    if (!body) return
    setBusy(true)
    setError('')
    try {
      const sent = await apiRequest('/api/customer/chat', { method: 'POST', body: { store_id: chatStore, thread_id: chatThreadId || null, body, ai_assist: aiAssist } })
      setChatThreadId(sent.thread_id)
      setChatDraft('')
      setChatMessages((current) => [...current, sent, sent.bot_message])
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  async function customerSignOut() {
    try {
      if (isDevAuthUser(account)) clearDevAuthSession()
      else if (identityPlatformAuth) await signOut(identityPlatformAuth)
      setAccount(null)
      setOrders([])
      setAiAssist(false)
      setMessage('You are signed out.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign out.')
    }
  }

  function continueAsDevelopmentCustomer() {
    try {
      startDevAuthSession('customer')
      setAccount(getDevAuthUser())
      setBusy(true)
      setError('')
      setMessage('')
      void apiRequest('/api/customer/orders')
        .then(setOrders)
        .catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not load customer requests.'))
        .finally(() => setBusy(false))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start the local development session.')
    }
  }

  const cartTotal = catalog
    .find((store) => store.id === cartStore)?.medicines
    .filter((medicine) => cart[medicine.id])
    .reduce((sum, medicine) => sum + Number(medicine.price) * cart[medicine.id], 0) || 0
  const hasAvailableMatches = catalog.some((store) => store.medicines.some((medicine) => medicine.available))
  const webSearchUrl = query.trim()
    ? `https://www.google.com/search?q=${encodeURIComponent(`${query.trim()} medicine`)}`
    : ''
  const activeSuggestionKey = medicineSuggestionKey(query, region, nearbyMode, nearbyLocation)
  const activeSuggestions = suggestionData?.key === activeSuggestionKey ? suggestionData.suggestions : []
  const activeCorrection = suggestionData?.key === activeSuggestionKey ? suggestionData.correction : null
  const activeSuggestionFailure = suggestionFailure?.key === activeSuggestionKey ? suggestionFailure.message : ''
  const customerName = account?.displayName?.trim()
    || orders.find((order) => order.customer_name?.trim())?.customer_name?.trim()
    || (isDevAuthUser(account) ? 'Riya Sharma' : 'Customer')
  const storefrontClassName = `storefront-page palette-${palette} ${theme === 'dark' ? 'storefront-theme-dark' : ''}`
  const switchTheme = () => setTheme((current) => current === 'light' ? 'dark' : 'light')
  const choosePalette = (value) => {
    setPalette(value)
    setPaletteOpen(false)
  }

  if (!locationSelected) return <main className={storefrontClassName}>
    <header className="storefront-header">
      <a className="storefront-brand" href="/"><span>V+</span><span>Venkateswara Medical Store</span></a>
      <div className="storefront-header-actions is-signed-out">
        <CustomerThemeControls
          theme={theme}
          palette={palette}
          paletteOpen={paletteOpen}
          paletteRef={paletteRef}
          onToggleTheme={switchTheme}
          onTogglePalette={() => setPaletteOpen((open) => !open)}
          onChoosePalette={choosePalette}
        />
      </div>
    </header>
    <section className="storefront-hero storefront-location-landing">
      <p className="storefront-eyebrow">CUSTOMER STORE DIRECTORY</p>
      <h1>Where are you looking<br />for <em>medicine?</em></h1>
      <p>Choose your location first. Then search nearby pharmacies, compare reported availability and prices, and chat with a pharmacy.</p>
      <section className="storefront-location-select" aria-label="Choose your search location">
        <p className="storefront-eyebrow">CHOOSE YOUR LOCATION</p>
        <div className="storefront-location-actions">
          <button type="button" className="storefront-button" onClick={useCurrentLocation} disabled={busy}>{busy ? 'Getting location…' : 'Use my current location'}</button>
          <button type="button" className="storefront-button secondary" onClick={() => { setShowMap(true); setError('') }} disabled={busy}>Search or pin a map location</button>
          {devAuthEnabled && <button type="button" className="storefront-button secondary" onClick={browseLocalDemo} disabled={busy}>Browse local demo · Hyderabad</button>}
        </div>
        <form className="storefront-area-search" onSubmit={chooseArea}>
          <label htmlFor="storefront-region">Or enter a city or locality</label>
          <div><input id="storefront-region" aria-label="City or locality" value={region} onChange={(event) => setRegion(event.target.value)} placeholder="City, town, or locality" minLength="2" maxLength="120" required /><button className="storefront-button secondary" disabled={busy}>Use this area</button></div>
        </form>
        <p className="storefront-location-privacy">Location access is optional. Coordinates selected from your device or map are used only for this search and are not saved to your account. Google Maps may process place searches.</p>
        {showMap && <GoogleLocationPicker selectedLocation={nearbyMode ? nearbyLocation : null} stores={catalog} onLocationSelect={chooseMapLocation} />}
      </section>
      {error && <p className="storefront-alert error" role="alert">{error}</p>}
      {message && <p className="storefront-alert" role="status">{message}</p>}
    </section>
    <footer className="storefront-footer">Choose a search area to continue. Pharmacy listings and availability must be confirmed by the pharmacy.</footer>
  </main>

  return <main className={storefrontClassName}>
    <header className="storefront-header">
      <a className="storefront-brand" href="/"><span>V+</span><span>Venkateswara Medical Store</span></a>
      <div className={`storefront-header-actions ${account ? 'is-signed-in' : 'is-signed-out'}`}>
        <button type="button" className="storefront-header-location" onClick={changeLocation} disabled={busy} aria-label={`Change search location, currently ${locationLabel}`}><strong>{locationLabel}</strong><span>Change location</span></button>
        <CustomerThemeControls
          theme={theme}
          palette={palette}
          paletteOpen={paletteOpen}
          paletteRef={paletteRef}
          onToggleTheme={switchTheme}
          onTogglePalette={() => setPaletteOpen((open) => !open)}
          onChoosePalette={choosePalette}
        />
        {account && <><span className="storefront-customer-name">{customerName}</span><button type="button" className="storefront-button secondary storefront-sign-out" onClick={customerSignOut}>Sign out</button></>}
        {!account && <a className="storefront-button secondary storefront-customer-signin" href="#customer-account">Customer sign in</a>}
      </div>
    </header>
    {(catalog.some(isDemoStore) || isDevAuthUser(account)) && <div className="storefront-demo-banner" role="note">
      LOCAL DEMO DATA · Pharmacy listings, stock, and prices are synthetic. Do not rely on them for real orders or contact the sample pharmacy.
    </div>}
    <section className="storefront-hero">
      <p className="storefront-eyebrow">CUSTOMER STORE DIRECTORY</p>
      <h1>Find a listed medicine.<br /><em>Ask your local pharmacy.</em></h1>
      <form className="storefront-search" onSubmit={search}>
        <input id="medicine-search-input" list="medicine-search-suggestions" aria-label="Medicine name" autoComplete="off" placeholder={devAuthEnabled && catalog.some(isDemoStore) ? 'Try DEMO - Paracetamol 500 mg' : 'Search a listed medicine'} value={query} disabled={busy} onChange={(event) => { setQuery(event.target.value); if (event.target.value.trim() !== catalogQuery) clearMedicineResults() }} required />
        <datalist id="medicine-search-suggestions">{activeSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
        <button className="storefront-button storefront-search-submit" disabled={busy || !locationSelected}>{busy ? 'Searching…' : nearbyMode ? 'Search within 25 km' : 'Search pharmacies in this area'}</button>
      </form>
      {activeCorrection && activeCorrection.toLocaleLowerCase() !== query.trim().toLocaleLowerCase() && <p className="storefront-medicine-correction" role="status">Possible spelling correction from local pharmacy listings: <button type="button" onClick={() => { setQuery(activeCorrection); setSuggestionFailure(null) }}>Use “{activeCorrection}”</button>. Confirm the medicine and strength with the pharmacy.</p>}
      {activeSuggestionFailure && <p className="storefront-suggestion-error" role="status">{activeSuggestionFailure}</p>}
      <details className="storefront-privacy-details">
        <summary>How request data and medicine safety are handled</summary>
        <p>Google Identity Platform manages your customer account email and any name you enter during registration. The name is shown in your signed-in customer header.</p>
        <p>When you submit an order or sourcing request, your name, contact details, delivery address, requested items, and any screenshot are stored with that request and shared with the pharmacy you selected so it can respond. Chat messages are also saved in the selected pharmacy conversation. Do not include symptoms, diagnoses, or unrelated health records.</p>
        <p>Search results and stock are supplied by participating pharmacies and can be out of date. Prescription medicines require pharmacist review. This service does not diagnose, recommend treatment, confirm an order, or arrange delivery or payment.</p>
      </details>
      <label className="storefront-ai-consent"><input type="checkbox" checked={aiAssist} onChange={(event) => setAiAssist(event.target.checked)} disabled={busy} /><span><strong>Optional AI medicine matching</strong> — if enabled, your medicine search or chat text and up to 250 public medicine names may be processed by Google Cloud Vertex AI in the configured region to match typos and synonyms. This feature requires a verified customer sign-in and may incur Google Cloud charges for the store. Do not enter symptoms, diagnoses, or personal details. AI only matches local catalog items or classifies store-support intent for fixed replies; it does not recommend medicines or provide medical advice. {!account && <em>Your opt-in will only be used after you sign in with a verified customer account.</em>}</span></label>
    </section>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    {!isIdentityPlatformConfigured && !devAuthEnabled && <p className="storefront-alert error">Customer accounts are unavailable until Google Identity Platform is configured.</p>}
    {!account && <section className="storefront-account" id="customer-account">
      <div><p className="storefront-eyebrow">CUSTOMER ACCOUNT</p><h2>{authMode === 'sign-up' ? 'Create an account to request an order' : 'Sign in to request an order'}</h2><p>Browse pharmacies and listed medicines without signing in. Sign in with your customer email to send an order or sourcing request. {devAuthEnabled && 'Local development sign-in is for synthetic test data only.'}</p></div>
      <form onSubmit={authenticate}>{authMode === 'sign-up' && <label>Full name<input name="display_name" type="text" required maxLength="100" autoComplete="name" /><small>Saved to your Google Identity Platform profile and shown in your customer header.</small></label>}<label>Email<input name="email" type="email" required autoComplete="email" /></label>{!resetMode && <label>Password<input name="password" type="password" required minLength="12" autoComplete={authMode === 'sign-up' ? 'new-password' : 'current-password'} /></label>}<button className="storefront-button" disabled={busy || !isIdentityPlatformConfigured}>{busy ? 'Please wait…' : resetMode ? 'Send reset link' : authMode === 'sign-up' ? 'Create customer account' : 'Sign in'}</button>{authMode === 'sign-in' && <button type="button" className="storefront-link" onClick={() => setResetMode(!resetMode)}>{resetMode ? 'Back to sign in' : 'Forgot password?'}</button>}<button type="button" className="storefront-link" onClick={() => { setResetMode(false); setAuthMode(authMode === 'sign-up' ? 'sign-in' : 'sign-up') }}>{authMode === 'sign-up' ? 'Already registered? Sign in' : 'New customer? Create an account'}</button></form>
      {devAuthEnabled && <div className="storefront-dev-auth"><p className="storefront-alert" role="note">Local-only development sign-in. Use only with a local development API and test data; this is not a real customer account.</p><button type="button" className="storefront-button secondary" onClick={continueAsDevelopmentCustomer} disabled={busy}>Continue as local development customer</button></div>}
    </section>}
    <section className="storefront-catalog">
      {catalogQuery && !hasAvailableMatches && <div className="storefront-empty storefront-search-empty">
        <p className="storefront-eyebrow">{error ? 'LOCAL SEARCH UNAVAILABLE' : 'NO LOCAL STOCK REPORTED'}</p>
        <h2>{error ? 'We could not check pharmacy listings' : catalog.length ? `“${catalogQuery}” is not reported available ${catalogNearby ? 'within 25 km of your location' : `in ${catalogRegion}`}` : catalogNearby ? 'No pharmacy with registered coordinates was found within 25 km' : `No participating pharmacy is registered in ${catalogRegion}`}</h2>
        <p>{error ? 'Search the wider web for now. Store messaging will be available again when local pharmacy search is working.' : catalog.length ? 'No pharmacy in this list reports the medicine as available. Would you like to ask one of these pharmacies to source it? The store must confirm availability, price, prescription review, and delivery.' : 'Try a different location to find participating pharmacies.'}</p>
        <div className="storefront-search-empty-actions">
          {!error && catalog.length > 0 && <a className="storefront-button secondary" href={webSearchUrl} target="_blank" rel="noopener noreferrer">Search the web</a>}
          {!error && catalog.length > 0 && (account
            ? <button type="button" className="storefront-button" onClick={() => openSourcingRequest(catalog[0].id, query.trim())}>Request from a listed pharmacy</button>
            : <a className="storefront-button" href="#customer-account">Sign in to request from a listed pharmacy</a>)}
        </div>
      </div>}
      {!catalogQuery && catalog.length > 0 && <div className="storefront-empty storefront-search-empty storefront-directory-summary">
        <p className="storefront-eyebrow">PARTICIPATING PHARMACIES</p>
        <h2>{catalog.length} {catalog.length === 1 ? 'pharmacy' : 'pharmacies'} {catalogNearby ? 'within 25 km' : `in ${catalogRegion}`}</h2>
        <p>Search for a medicine above to check reported availability at each pharmacy.</p>
      </div>}
      {catalog.map((store) => <article className="storefront-store" key={store.id}>
        <div className="storefront-store-heading"><div><p className="storefront-eyebrow">PHARMACY · {store.region}{store.distance_km != null && <> · {store.distance_km} km away</>}</p><h2>{store.name}</h2></div><div className="storefront-store-actions">{account && store.medicines.some((medicine) => medicine.available) && <button type="button" className={`storefront-button ${cartStore === store.id ? '' : 'secondary'}`} onClick={() => chooseStore(store.id)}>{cartStore === store.id ? 'Selected pharmacy' : 'Choose this pharmacy'}</button>}<button type="button" className="storefront-button secondary" onClick={() => { setChatStore(store.id); setChatOpen(true) }}>Chat with pharmacy</button></div></div>
        {(store.address || store.phone || store.email) && <p className="storefront-store-profile">{store.address}{store.phone && <> · <a href={`tel:${encodeURIComponent(store.phone)}`}>{store.phone}</a></>}{store.email && <> · <a href={`mailto:${encodeURIComponent(store.email)}`}>{store.email}</a></>}</p>}
        {store.medicines.length ? <div className="storefront-medicines">{store.medicines.map((medicine) => <div className="storefront-medicine" key={medicine.id}>
          <div><strong>{medicine.name}</strong><span>{medicine.brand || medicine.company || medicine.category}</span>{medicine.ai_assisted && <small className="storefront-ai-match">AI-assisted name match · confirm with pharmacy</small>}<small>{medicine.available ? 'Availability reported' : 'Currently out of stock'}</small>{medicine.prescription_required && <small className="prescription-note">Prescription required · pharmacist review</small>}<MedicineLabelInformation information={medicine.label_information} medicineName={medicine.name} /></div>
          <div className="storefront-medicine-actions"><strong>₹{medicine.price}</strong>{medicine.available ? <button type="button" disabled={!account || busy || cartStore !== store.id} onClick={() => addToCart(store.id, medicine.id)}>{cart[medicine.id] ? `Add another (${cart[medicine.id]})` : 'Add to request'}</button> : <button type="button" className="storefront-button secondary" disabled={!account || busy} onClick={() => openSourcingRequest(store.id, medicine.name)}>Ask this pharmacy to source</button>}</div>
        </div>)}</div> : catalogQuery && !error && <p className="storefront-no-match">No matching listing here. You can ask this pharmacy to source the medicine.</p>}
        {catalogQuery && !error && account && !store.medicines.some((medicine) => medicine.available) && <div className="storefront-store-order-actions"><a className="storefront-button secondary" href={webSearchUrl} target="_blank" rel="noopener noreferrer">Search the web</a><button type="button" className="storefront-button" onClick={() => openSourcingRequest(store.id)}>Request from {store.name}</button></div>}
      </article>)}
      {!catalogQuery && !catalog.length && !busy && !error && <div className="storefront-empty"><h2>{catalogNearby ? 'No pharmacies found within 25 km' : `No pharmacies found in ${catalogRegion}`}</h2><p>Try a different location or select a nearby area.</p></div>}
    </section>
    {sourcingOpen && account && catalog.length > 0 && <section className="storefront-account storefront-sourcing-request">
      <div><p className="storefront-eyebrow">MEDICINE SOURCING REQUEST</p><h2>Ask a pharmacy to source it</h2><p>Attach a web-search screenshot. The pharmacy will check availability, prescription requirements, delivery, and price. This request is not an accepted order.</p></div>
      <form onSubmit={submitSourcingRequest}>
        <label>Selected pharmacy<select name="sourcing_store" value={sourcingStore || catalog[0].id} onChange={(event) => setSourcingStore(event.target.value)}>{catalog.map((store) => <option key={store.id} value={store.id}>{store.name} · {store.region}</option>)}</select></label>
        <label>Medicine name<input name="sourcing_medicine" required maxLength="160" defaultValue={query.trim()} /></label>
        <label>Quantity<input name="sourcing_quantity" type="number" min="1" max="20" defaultValue="1" required /></label>
        <label>Full name<input name="sourcing_name" required maxLength="100" autoComplete="name" /></label>
        <label>Phone<input name="sourcing_phone" type="tel" required minLength="7" maxLength="32" autoComplete="tel" /></label>
        <label>Full delivery address<textarea name="sourcing_address" required minLength="8" maxLength="600" autoComplete="street-address" /></label>
        <div className="storefront-screenshot-tools">
          <button type="button" className="storefront-button secondary" onClick={() => void captureSearchScreenshot()} disabled={capturingScreen}>{capturingScreen ? 'Capturing…' : 'Capture web-search screenshot'}</button>
          <label className="storefront-button secondary">Upload screenshot<input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseSourcingScreenshot} /></label>
          <small>Select the browser tab/screen showing the web search when the browser asks. You can also upload a screenshot saved on your device. Images are limited to 2 MB.</small>
          {sourcingImage && <div className="storefront-screenshot-preview"><img src={sourcingImage} alt={`Screenshot attached: ${sourcingImageName}`} /><button type="button" className="storefront-link" onClick={() => { setSourcingImage(''); setSourcingImageName('') }}>Remove screenshot</button></div>}
        </div>
        <label className="storefront-consent"><input name="sourcing_privacy_notice" type="checkbox" required /><span>I agree to share my name, contact details, delivery address, requested medicine, and screenshot with the selected pharmacy ({privacyNoticeVersion}).</span></label>
        <button className="storefront-button" disabled={busy || capturingScreen || !sourcingImage}>{busy ? 'Sending…' : 'Send sourcing request'}</button>
        <button type="button" className="storefront-link" onClick={() => setSourcingOpen(false)}>Cancel</button>
      </form>
    </section>}
    {account && Boolean(Object.keys(cart).length) && <section className="storefront-account">
      <div><p className="storefront-eyebrow">ORDER REQUEST · NO PAYMENT</p><h2>Send a request to the selected store</h2><p>Estimated item total ₹{cartTotal.toFixed(2)}. The store must verify stock, price, and any prescription before confirming.</p></div>
      <form onSubmit={submitOrder}><label>Full name<input name="name" required maxLength="100" /></label><label>Phone<input name="phone" type="tel" required minLength="7" maxLength="32" /></label><label>Delivery address<textarea name="address" required minLength="8" maxLength="600" /></label><label className="storefront-consent"><input name="privacy_notice" type="checkbox" required /><span>I understand my contact, address, and requested items will be shared with this store to respond to my request ({privacyNoticeVersion}).</span></label><button className="storefront-button" disabled={busy}>{busy ? 'Sending…' : 'Submit order request'}</button><small>Prescription-required items are never automatically approved. No online payment or delivery is arranged by this request.</small></form>
    </section>}
    {account && <section className="storefront-orders"><div className="storefront-store-heading"><div><p className="storefront-eyebrow">YOUR REQUESTS</p><h2>Order status</h2><p className="storefront-refresh-note">Updates every 5 minutes and when you return to this page.</p></div><button type="button" className="storefront-button secondary" onClick={() => void refreshCustomerOrders()}>Refresh</button></div>
      {orders.map((order) => {
        const itemSummary = order.sourcing_medicine_name
          ? `${order.sourcing_quantity} × ${order.sourcing_medicine_name}`
          : order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')
        const statusLabel = order.status.replaceAll('_', ' ')
        return <article className="storefront-order" key={order.id}><div><strong>{itemSummary}</strong><span>{order.store_name} · {order.region}</span><span>Request #{order.id} · {new Date(order.created_at).toLocaleString('en-IN')}</span>{order.bill && <span>Final bill total: ₹{order.bill.total}</span>}</div><div><button type="button" className={`storefront-status storefront-status-button status-${order.status}`} onClick={() => setSelectedOrder(order)} aria-haspopup="dialog" aria-label={`View ${statusLabel} status for request ${order.id}`}>{statusLabel}</button>{order.bill && <button type="button" className="storefront-button secondary" onClick={() => downloadInvoice(order)}>Download electronic bill</button>}</div></article>
      })}
      {!orders.length && <p>No order requests yet.</p>}
    </section>}
    {selectedOrder && <div className="storefront-order-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedOrder(null) }} onKeyDown={(event) => { if (event.key === 'Escape') setSelectedOrder(null) }}>
      <section className="storefront-order-dialog" role="dialog" aria-modal="true" aria-labelledby="storefront-order-dialog-title">
        <div className="storefront-order-dialog-heading"><div><p className="storefront-eyebrow">CUSTOMER REQUEST · #{selectedOrder.id}</p><h2 id="storefront-order-dialog-title">Request status</h2></div><button type="button" className="storefront-order-dialog-close" onClick={() => setSelectedOrder(null)} aria-label="Close request details" autoFocus>×</button></div>
        <div className="storefront-order-status-summary"><span className={`storefront-status status-${selectedOrder.status}`}>{selectedOrder.status.replaceAll('_', ' ')}</span><p>{selectedOrder.status === 'reviewing'
          ? 'The pharmacy is reviewing your request and checking availability. Prescription-required items need pharmacist review.'
          : selectedOrder.status === 'requested'
            ? 'Your request was sent to the pharmacy. It has not been confirmed yet.'
            : selectedOrder.status === 'confirmed'
              ? 'The pharmacy confirmed the request. Review any bill details and contact the pharmacy directly with questions.'
              : selectedOrder.status === 'completed'
                ? 'The pharmacy marked this request completed. Contact the pharmacy if you need more information.'
                : 'The pharmacy could not fulfil this request. Contact the pharmacy directly if you need clarification.'}</p></div>
        <dl className="storefront-order-details">
          <div><dt>Requested items</dt><dd>{selectedOrder.sourcing_medicine_name
            ? `${selectedOrder.sourcing_quantity} × ${selectedOrder.sourcing_medicine_name}`
            : selectedOrder.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}</dd></div>
          <div><dt>Pharmacy</dt><dd>{selectedOrder.store_name} · {selectedOrder.region}</dd></div>
          <div><dt>Request number</dt><dd>#{selectedOrder.id}</dd></div>
          <div><dt>Submitted</dt><dd>{new Date(selectedOrder.created_at).toLocaleString('en-IN')}</dd></div>
          {selectedOrder.bill && <div><dt>Final bill total</dt><dd>₹{selectedOrder.bill.total}</dd></div>}
        </dl>
        <p className="storefront-order-dialog-note">This request does not collect payment or arrange delivery. Confirm current stock, price, and any prescription requirements with the pharmacy.</p>
        <div className="storefront-order-dialog-actions">{selectedOrder.bill && <button type="button" className="storefront-button secondary" onClick={() => downloadInvoice(selectedOrder)}>Download electronic bill</button>}<button type="button" className="storefront-button" onClick={() => setSelectedOrder(null)}>Close details</button></div>
      </section>
    </div>}
    <footer className="storefront-legal-note">This platform does not independently verify pharmacy licences or pharmacist registrations. Store listings, stock, and prices must be confirmed by the pharmacy. It does not provide medical advice. <a href="/compliance.html">Regulatory readiness information</a></footer>
    {!catalog.length && <button className={`storefront-chat-launcher ${chatOpen ? 'is-open' : ''}`} type="button" onClick={() => setChatOpen((open) => !open)} aria-expanded={chatOpen} aria-controls="storefront-chat-widget">
      <span aria-hidden="true">{chatOpen ? '×' : '✦'}</span>{chatOpen ? 'Close chat' : 'Chat with us'}
    </button>}
    {chatOpen && <section className="storefront-chat-widget" id="storefront-chat-widget" aria-label="Pharmacy chat assistant">
      <div className="storefront-chat-widget-heading"><div><span className="storefront-chat-status-dot" /><div><strong>Pharmacy assistant</strong><small>Inventory-grounded replies · store staff can follow up</small></div></div><button type="button" aria-label="Close chat" onClick={() => setChatOpen(false)}>×</button></div>
      {!catalog.length ? <p className="storefront-chat-widget-note">No participating stores are available to chat with right now.</p> : <>
        <label className="storefront-chat-store">Choose a pharmacy
          <select value={chatStore || catalog[0].id} onChange={(event) => setChatStore(event.target.value)}>
            {catalog.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>
        <div className="storefront-chat-widget-messages" aria-live="polite">
          {!chatMessages.length && <p className="from-bot"><strong>Store assistant:</strong> Hi! Ask me about listed medicine availability or price. I can’t provide medical advice.</p>}
          {chatMessages.map((item) => <p className={item.sender === 'customer' ? 'from-customer' : item.sender === 'bot' ? 'from-bot' : ''} key={item.id}><strong>{item.sender === 'customer' ? 'You' : item.sender === 'bot' ? 'Store assistant' : 'Store'}:</strong> {item.body}</p>)}
        </div>
        {account ? <form className="storefront-chat-form" onSubmit={sendChat}><input name="message" maxLength="1000" required value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder="Ask about medicine availability" aria-label="Your message" /><button className="storefront-button" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button></form> : <div className="storefront-chat-login"><p>Sign in with a verified customer account to start chatting.</p><a className="storefront-button" href="#customer-account">Sign in to chat</a></div>}
        <p className="storefront-chat-widget-note">For availability and store information only. When AI assist is enabled, chat text may be processed by Vertex AI to match catalog names or classify store-support questions for fixed replies. For medical advice, contact a pharmacist.</p>
      </>}
    </section>}
    <footer className="storefront-footer">Availability can change. A licensed pharmacist must review prescription medicines and confirm every order. This service does not provide diagnosis or medical advice.</footer>
  </main>
}

export function StorefrontProfile() {
  const [settings, setSettings] = useState({
    enabled: false,
    store_name: '',
    store_address: '',
    region: '',
    postal_code: '',
    latitude: null,
    longitude: null,
    contact_phone: '',
    contact_email: '',
    notification_email: '',
  })
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const refreshInFlight = useRef(null)
  const active = useRef(false)
  const lastRefreshAt = useRef(0)
  const refreshTimer = useRef(null)

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return refreshInFlight.current
    lastRefreshAt.current = Date.now()
    setRefreshing(true)
    const request = (async () => {
      try {
        const currentSettings = await apiRequest('/api/storefront/settings')
        if (active.current) {
          setSettings(currentSettings)
          setSettingsLoaded(true)
          setError('')
        }
      } catch (cause) {
        if (active.current) setError(cause.message)
        throw cause
      } finally {
        if (active.current) setRefreshing(false)
      }
    })()
    refreshInFlight.current = request
    try {
      await request
    } finally {
      if (refreshInFlight.current === request) refreshInFlight.current = null
    }
  }, [])

  useEffect(() => {
    active.current = true
    void refresh().catch((cause) => { if (active.current) setError(cause.message) })

    function scheduleRefresh() {
      refreshTimer.current = window.setTimeout(async () => {
        if (!active.current) return
        if (document.visibilityState === 'visible') {
          try {
            await refresh()
          } catch (cause) {
            if (active.current) setError(cause.message)
          }
        }
        scheduleRefresh()
      }, inboxRefreshIntervalMs)
    }

    function refreshWhenActive() {
      if (document.visibilityState !== 'visible' || Date.now() - lastRefreshAt.current < 10_000) return
      void refresh().catch((cause) => { if (active.current) setError(cause.message) })
    }

    scheduleRefresh()
    window.addEventListener('focus', refreshWhenActive)
    document.addEventListener('visibilitychange', refreshWhenActive)
    return () => {
      active.current = false
      window.clearTimeout(refreshTimer.current)
      window.removeEventListener('focus', refreshWhenActive)
      document.removeEventListener('visibilitychange', refreshWhenActive)
    }
  }, [refresh])

  function captureShopCoordinates() {
    setBusy(true)
    setError('')
    void getCurrentPosition({ enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 })
      .then((position) => {
        setSettings((current) => ({
          ...current,
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        }))
        setMessage('Shop coordinates filled in. Save the profile to publish nearby search.')
        setBusy(false)
      })
      .catch((cause) => {
        setBusy(false)
        setError(isLocationPermissionDenied(cause)
          ? 'Location permission was denied. Enter the shop coordinates manually.'
          : cause instanceof Error && cause.message.includes('not supported')
            ? 'Location access is not supported by this browser. Enter the coordinates manually.'
            : 'Could not get the shop location. Try again or enter the coordinates manually.')
      })
  }

  async function saveSettings(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const saved = await apiRequest('/api/storefront/settings', {
        method: 'PUT',
        body: {
          enabled: form.get('enabled') === 'on',
          store_name: form.get('store_name'),
          store_address: form.get('store_address'),
          region: form.get('region'),
          postal_code: form.get('postal_code'),
          latitude: form.get('latitude') ? Number(form.get('latitude')) : null,
          longitude: form.get('longitude') ? Number(form.get('longitude')) : null,
          contact_phone: form.get('contact_phone'),
          contact_email: form.get('contact_email'),
          notification_email: form.get('notification_email') || null,
        },
      })
      setSettings(saved)
      setSettingsLoaded(true)
      setMessage('Public storefront settings saved.')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="storefront-admin storefront-profile">
    <div className="storefront-admin-heading">
      <div>
        <p className="storefront-eyebrow">STORE PROFILE</p>
        <h2>Profile</h2>
        <p>Manage the public store details customers see when they browse nearby pharmacies.</p>
        <p className="storefront-compliance-warning" role="note">Before publishing, independently confirm the pharmacy’s current drug-sale licence and pharmacist credentials with the relevant authority. This platform does not collect or verify licences or grant government approval. <a href="/compliance.html">Review launch requirements</a>.</p>
        <a className="storefront-button secondary" href="/shop" target="_blank" rel="noreferrer">Preview customer store</a>
      </div>
      <button type="button" className="storefront-button secondary" onClick={() => void refresh().catch((cause) => setError(cause.message))} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh profile'}</button>
    </div>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    {settingsLoaded ? <form className="storefront-admin-settings" onSubmit={saveSettings}>
      <label>Shop name<input name="store_name" required maxLength="120" defaultValue={settings.store_name} key={`store-name-${settings.store_name}`} /></label>
      <label>Full shop address<input name="store_address" required minLength="8" maxLength="600" defaultValue={settings.store_address} key={`store-address-${settings.store_address}`} /></label>
      <label>City or locality<input name="region" required minLength="2" maxLength="120" defaultValue={settings.region} key={`region-${settings.region}`} placeholder="e.g. Hyderabad" /></label>
      <label>Shop PIN code<input name="postal_code" inputMode="numeric" pattern="[1-9][0-9]{5}" minLength="6" maxLength="6" required defaultValue={settings.postal_code} key={`postal-code-${settings.postal_code}`} /></label>
      <div className="storefront-coordinate-fields">
        <label>Shop latitude<input name="latitude" type="number" min="-90" max="90" step="any" defaultValue={settings.latitude ?? ''} key={`latitude-${settings.latitude}`} placeholder="e.g. 17.3850" /></label>
        <label>Shop longitude<input name="longitude" type="number" min="-180" max="180" step="any" defaultValue={settings.longitude ?? ''} key={`longitude-${settings.longitude}`} placeholder="e.g. 78.4867" /></label>
        <button type="button" className="storefront-button secondary" onClick={captureShopCoordinates} disabled={busy}>Use this device’s location</button>
        <small>Optional but required for map and 25 km discovery. If this storefront is enabled, these exact coordinates appear as a public map pin; use the shop entrance, not a private residence.</small>
      </div>
      <label>Customer contact phone<input name="contact_phone" type="tel" required minLength="7" maxLength="32" defaultValue={settings.contact_phone} key={`contact-phone-${settings.contact_phone}`} /></label>
      <label>Customer contact email<input name="contact_email" type="email" required maxLength="254" defaultValue={settings.contact_email} key={`contact-email-${settings.contact_email}`} /></label>
      <label className="storefront-consent"><input name="enabled" type="checkbox" defaultChecked={settings.enabled} key={`enabled-${settings.enabled}`} /><span>Enable this store in the public customer catalog</span></label>
      <label>Order notification email<input name="notification_email" type="email" maxLength="254" defaultValue={settings.notification_email || ''} key={`email-${settings.notification_email || ''}`} placeholder="orders@your-store.example" /></label>
      <small>When enabled, customers can see your shop name, address, and contact details. Order alerts are sent to this notification email (or the contact email if blank) when SendGrid is configured.</small>
      <button className="storefront-button" disabled={busy}>{busy ? 'Saving…' : 'Save shop profile'}</button>
    </form> : <p className="storefront-profile-loading" role="status">Loading store profile…</p>}
  </section>
}

export function StorefrontAdmin() {
  const [orders, setOrders] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [orderScreenshots, setOrderScreenshots] = useState({})
  const [orderFilter, setOrderFilter] = useState('all')
  const [orderSearch, setOrderSearch] = useState('')
  const [orderSort, setOrderSort] = useState('attention')
  const [replyTemplateId, setReplyTemplateId] = useState('received')
  const [orderNow, setOrderNow] = useState(Date.now)
  const knownOrderIds = useRef(null)
  const pollingOrders = useRef(false)
  const orderPollTimer = useRef(null)
  const refreshInFlight = useRef(null)
  const refreshRef = useRef(null)
  const lastRefreshAt = useRef(0)

  const updateOrders = useCallback((currentOrders) => {
    setOrderNow(Date.now())
    const currentIds = new Set(currentOrders.map((order) => order.id))
    if (knownOrderIds.current) {
      const newRequests = currentOrders.filter((order) => !knownOrderIds.current.has(order.id))
      if (newRequests.length) {
        setMessage(`${newRequests.length} new customer order request${newRequests.length === 1 ? '' : 's'} received.`)
      }
    }
    knownOrderIds.current = currentIds
    setOrders(currentOrders)
  }, [])

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return refreshInFlight.current
    lastRefreshAt.current = Date.now()
    const request = (async () => {
      try {
        const currentOrders = await apiRequest('/api/orders')
        updateOrders(currentOrders)
      } catch (cause) {
        setError(cause.message)
        throw cause
      }
    })()
    refreshInFlight.current = request
    try {
      await request
    } finally {
      if (refreshInFlight.current === request) refreshInFlight.current = null
    }
  }, [updateOrders])

  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])

  useEffect(() => {
    let active = true
    lastRefreshAt.current = Date.now()
    apiRequest('/api/orders').then((currentOrders) => {
      if (!active) return
      updateOrders(currentOrders)
    }).catch((cause) => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [updateOrders])

  useEffect(() => {
    pollingOrders.current = true
    async function pollOrders() {
      if (!pollingOrders.current) return
      try {
        if (document.visibilityState === 'visible') await refreshRef.current?.()
      } catch (cause) {
        if (pollingOrders.current) setError(cause.message)
      } finally {
        if (pollingOrders.current) orderPollTimer.current = window.setTimeout(pollOrders, inboxRefreshIntervalMs)
      }
    }
    const refreshWhenActive = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRefreshAt.current < 10_000) return
      void refreshRef.current?.().catch((cause) => {
        if (pollingOrders.current) setError(cause.message)
      })
    }
    orderPollTimer.current = window.setTimeout(pollOrders, inboxRefreshIntervalMs)
    window.addEventListener('focus', refreshWhenActive)
    document.addEventListener('visibilitychange', refreshWhenActive)
    return () => {
      pollingOrders.current = false
      window.clearTimeout(orderPollTimer.current)
      window.removeEventListener('focus', refreshWhenActive)
      document.removeEventListener('visibilitychange', refreshWhenActive)
    }
  }, [])

  async function updateOrder(order, status, formData = null) {
    setBusy(true)
    setError('')
    try {
      const body = { status }
      if (status === 'confirmed' && formData) {
        const items = order.sourcing_medicine_name
          ? [{ name: order.sourcing_medicine_name, quantity: order.sourcing_quantity }]
          : order.items.map((item) => ({ name: item.name, quantity: item.quantity }))
        body.bill_lines = items.map((item, index) => ({
          ...item,
          unit_price: formData.get(`unit_price_${index}`),
        }))
        body.delivery_fee = formData.get('delivery_fee')
        body.tax_amount = formData.get('tax_amount')
        body.payment_details = formData.get('payment_details')
        body.pharmacist_review_completed = formData.get('pharmacist_review_completed') === 'on'
      }
      await apiRequest(`/api/orders/${order.id}`, { method: 'PATCH', body })
      await refresh()
      setMessage(`Order #${order.id} updated to ${status}.`)
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleOrderScreenshot(order) {
    if (orderScreenshots[order.id]) {
      setOrderScreenshots((current) => {
        const next = { ...current }
        delete next[order.id]
        return next
      })
      return
    }
    setError('')
    try {
      const result = await apiRequest(`/api/orders/${order.id}/screenshot`)
      setOrderScreenshots((current) => ({ ...current, [order.id]: result.screenshot_data }))
    } catch (cause) {
      setError(cause.message)
    }
  }

  const agingThresholdMs = 24 * 60 * 60 * 1000
  const openOrderStatuses = new Set(['requested', 'reviewing'])
  const getOrderTimestamp = (order) => {
    const timestamp = Date.parse(order.created_at || '')
    return Number.isFinite(timestamp) ? timestamp : null
  }
  const needsActionOrders = orders.filter((order) => openOrderStatuses.has(order.status))
  const pharmacistReviewOrders = needsActionOrders.filter((order) => order.requires_pharmacist_review)
  const agingOrders = needsActionOrders.filter((order) => {
    const timestamp = getOrderTimestamp(order)
    return timestamp !== null && orderNow - timestamp >= agingThresholdMs
  })
  const orderFilters = [
    { value: 'all', label: 'All requests' },
    { value: 'open', label: 'Needs action' },
    { value: 'pharmacist', label: 'Pharmacist review' },
    { value: 'aging', label: 'Open 24+ hours' },
    { value: 'requested', label: 'Requested' },
    { value: 'reviewing', label: 'In review' },
    { value: 'confirmed', label: 'Confirmed' },
    { value: 'completed', label: 'Completed' },
    { value: 'declined', label: 'Declined' },
  ]
  const replyTemplates = [
    {
      id: 'received',
      label: 'Request received',
      text: 'We have received your request. It is not confirmed yet; our pharmacy team will check current availability and the final details, then update you.',
    },
    {
      id: 'reviewing',
      label: 'Review in progress',
      text: 'Our pharmacy team is reviewing your request. Availability and final details are not confirmed yet. We will update you when the review is complete.',
    },
    {
      id: 'pharmacist',
      label: 'Pharmacist review pending',
      text: 'A responsible pharmacist must review this request before the pharmacy can confirm it. We will share an update after that review.',
    },
  ]
  const activeReplyTemplate = replyTemplates.find((template) => template.id === replyTemplateId) || replyTemplates[0]
  const normalizedOrderSearch = orderSearch.trim().toLowerCase()
  const matchingOrders = orders.filter((order) => {
    const matchesFilter = orderFilter === 'all'
      || (orderFilter === 'open' && openOrderStatuses.has(order.status))
      || (orderFilter === 'pharmacist' && openOrderStatuses.has(order.status) && order.requires_pharmacist_review)
      || (orderFilter === 'aging' && agingOrders.some((agingOrder) => agingOrder.id === order.id))
      || order.status === orderFilter
    if (!matchesFilter) return false
    if (!normalizedOrderSearch) return true
    const itemNames = [
      order.sourcing_medicine_name,
      ...(Array.isArray(order.items) ? order.items.map((item) => item.name) : []),
    ].filter(Boolean)
    return [`#${order.id}`, String(order.id), ...itemNames].join(' ').toLowerCase().includes(normalizedOrderSearch)
  })
  const sortedOrders = matchingOrders.slice().sort((left, right) => {
    const leftTime = getOrderTimestamp(left)
    const rightTime = getOrderTimestamp(right)
    if (orderSort === 'attention') {
      const actionOrder = Number(!openOrderStatuses.has(left.status)) - Number(!openOrderStatuses.has(right.status))
      if (actionOrder) return actionOrder
      const ageOrder = Number(rightTime !== null && orderNow - rightTime >= agingThresholdMs) - Number(leftTime !== null && orderNow - leftTime >= agingThresholdMs)
      if (ageOrder) return ageOrder
    }
    if (leftTime === null) return rightTime === null ? 0 : 1
    if (rightTime === null) return -1
    return orderSort === 'oldest' || orderSort === 'attention' ? leftTime - rightTime : rightTime - leftTime
  })

  async function copyReplyTemplate() {
    setError('')
    if (!navigator.clipboard?.writeText) {
      setError('Clipboard access is unavailable in this browser. You can select and copy the template text manually.')
      return
    }
    try {
      await navigator.clipboard.writeText(activeReplyTemplate.text)
      setMessage('Template copied. Review it before sharing; no message was sent.')
    } catch (cause) {
      setError(cause instanceof Error ? `Could not copy the template: ${cause.message}` : 'Could not copy the template. Select and copy the text manually.')
    }
  }

  return <section className="storefront-admin">
    <div className="storefront-admin-heading"><div><p className="storefront-eyebrow">OWNER ONLY</p><h2>Online order requests</h2><p>Catalog visibility is controlled per medicine in Inventory. Online requests never charge a customer or reserve stock. This inbox refreshes every 5 minutes and when you return to this page.</p><a className="storefront-button secondary" href="/shop" target="_blank" rel="noreferrer">Preview customer store</a></div><button type="button" className="storefront-button secondary" onClick={() => void refresh().catch((cause) => setError(cause.message))}>Refresh inbox</button></div>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    <section className="storefront-order-desk" aria-labelledby="storefront-order-desk-title">
      <div className="storefront-order-desk-heading">
        <div><p className="storefront-eyebrow">LOCAL-ONLY ORDER INSIGHTS</p><h3 id="storefront-order-desk-title">Smart order desk</h3><p>Queue summaries and filters run in this browser using order status and timestamps. No order data is sent to an AI service, and these tools do not make pharmacist or fulfillment decisions.</p></div>
        <span className="storefront-local-only-badge">No AI requests</span>
      </div>
      <div className="storefront-order-metrics">
        <button type="button" className={`storefront-order-metric ${orderFilter === 'open' ? 'is-active' : ''}`} aria-pressed={orderFilter === 'open'} onClick={() => setOrderFilter(orderFilter === 'open' ? 'all' : 'open')}>
          <span>Needs action</span><strong>{needsActionOrders.length}</strong><small>Requested or in review</small>
        </button>
        <button type="button" className={`storefront-order-metric ${orderFilter === 'pharmacist' ? 'is-active' : ''}`} aria-pressed={orderFilter === 'pharmacist'} onClick={() => setOrderFilter(orderFilter === 'pharmacist' ? 'all' : 'pharmacist')}>
          <span>Pharmacist review</span><strong>{pharmacistReviewOrders.length}</strong><small>Still awaiting review</small>
        </button>
        <button type="button" className={`storefront-order-metric ${orderFilter === 'aging' ? 'is-active' : ''}`} aria-pressed={orderFilter === 'aging'} onClick={() => setOrderFilter(orderFilter === 'aging' ? 'all' : 'aging')}>
          <span>Open 24+ hours</span><strong>{agingOrders.length}</strong><small>Based on request time</small>
        </button>
      </div>
      <p className="storefront-order-desk-summary">
        {needsActionOrders.length
          ? `${needsActionOrders.length} request${needsActionOrders.length === 1 ? ' needs' : 's need'} store follow-up. ${pharmacistReviewOrders.length} ${pharmacistReviewOrders.length === 1 ? 'requires' : 'require'} responsible pharmacist review before confirmation.`
          : 'No requests are currently waiting for store action.'}
        {agingOrders.length > 0 && ` ${agingOrders.length} open request${agingOrders.length === 1 ? ' is' : 's are'} more than 24 hours old.`}
      </p>
      <div className="storefront-order-tools">
        <label>Search requests
          <input type="search" value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} aria-label="Search requests by request ID or medicine name" placeholder="Request # or medicine name" />
          <small>Search stays local and checks request IDs and listed medicine names only.</small>
        </label>
        <label>Filter by status
          <select value={orderFilter} onChange={(event) => setOrderFilter(event.target.value)}>{orderFilters.map((filter) => <option key={filter.value} value={filter.value}>{filter.label}</option>)}</select>
        </label>
        <label>Sort requests
          <select value={orderSort} onChange={(event) => setOrderSort(event.target.value)}>
            <option value="attention">Open and older first</option>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </div>
      <div className="storefront-order-template">
        <div><h4>Response templates</h4><p>Static drafts only. They are not AI-generated or sent automatically; review before sharing.</p></div>
        <div className="storefront-order-template-controls">
          <select aria-label="Choose a response template" value={replyTemplateId} onChange={(event) => setReplyTemplateId(event.target.value)}>{replyTemplates.map((template) => <option key={template.id} value={template.id}>{template.label}</option>)}</select>
          <button type="button" className="storefront-button secondary" onClick={() => void copyReplyTemplate()}>Copy template</button>
        </div>
        <p className="storefront-order-template-preview">{activeReplyTemplate.text}</p>
      </div>
    </section>
    <h3>Order requests</h3>
    {orders.length > 0 && <p className="storefront-order-results">Showing {sortedOrders.length} of {orders.length} requests</p>}
    {!orders.length && <p>No order requests.</p>}
    {!!orders.length && !sortedOrders.length && <div className="storefront-empty storefront-order-empty"><h4>No matching requests</h4><p>Try a different search or reset the queue filters.</p><button type="button" className="storefront-button secondary" onClick={() => { setOrderFilter('all'); setOrderSearch(''); setOrderSort('attention') }}>Reset filters</button></div>}
    {sortedOrders.map((order) => {
      const timestamp = getOrderTimestamp(order)
      const ageMinutes = timestamp === null ? null : Math.max(0, Math.floor((orderNow - timestamp) / 60_000))
      const ageLabel = ageMinutes === null
        ? 'Request time unavailable'
        : ageMinutes < 1
          ? 'Received just now'
          : ageMinutes < 60
            ? `Received ${ageMinutes}m ago`
            : ageMinutes < 1_440
              ? `Received ${Math.floor(ageMinutes / 60)}h ago`
              : `Received ${Math.floor(ageMinutes / 1_440)}d ago`
      return <article className="storefront-admin-order" key={order.id}>
        <div className="storefront-admin-order-heading"><div><strong>Request #{order.id} · {order.customer_name}</strong><span>{order.customer_email} · {order.customer_phone}</span><span>{order.delivery_address}</span><span>{new Date(order.created_at).toLocaleString('en-IN')} · {ageLabel}</span></div><span className={`storefront-status status-${order.status}`}>{order.status}</span></div>
        {order.sourcing_medicine_name ? <div><strong>Sourcing request: {order.sourcing_quantity} × {order.sourcing_medicine_name}</strong><div className="storefront-admin-screenshot"><button type="button" className="storefront-button secondary" onClick={() => void toggleOrderScreenshot(order)}>{orderScreenshots[order.id] ? 'Hide screenshot' : 'View customer screenshot'}</button>{orderScreenshots[order.id] && <><a href={orderScreenshots[order.id]} download={`sourcing-request-${order.id}-screenshot`}>Download customer screenshot</a><img src={orderScreenshots[order.id]} alt={`Customer web-search screenshot for ${order.sourcing_medicine_name}`} /></>}</div></div> : <ul>{order.items.map((item) => <li key={item.medicine_id}>{item.quantity} × {item.name} · ₹{item.unit_price}{item.prescription_required ? ' · PRESCRIPTION REQUIRED' : ''}</li>)}</ul>}
        {order.requires_pharmacist_review && <p className="prescription-note">A responsible pharmacist must review prescription requirements and eligibility for sale before confirming this request.</p>}
        {order.bill && <div className="storefront-admin-bill"><strong>Bill total: ₹{order.bill.total}</strong><span>Payment instructions: {order.bill.payment_details}</span></div>}
        <div className="storefront-admin-actions">
          {order.status === 'requested' && <button className="storefront-button secondary" disabled={busy} onClick={() => void updateOrder(order, 'reviewing')}>Start review</button>}
          {['requested', 'reviewing', 'confirmed'].includes(order.status) && <button className="storefront-button danger" disabled={busy} onClick={() => void updateOrder(order, 'declined')}>Decline</button>}
          {order.status === 'confirmed' && <button className="storefront-button secondary" disabled={busy} onClick={() => void updateOrder(order, 'completed')}>Mark completed</button>}
        </div>
        {order.status === 'reviewing' && <form className="storefront-admin-bill-form" onSubmit={(event) => { event.preventDefault(); void updateOrder(order, 'confirmed', new FormData(event.currentTarget)) }}>
          <h4>Accept request and issue electronic bill</h4>
          {(order.sourcing_medicine_name ? [{ name: order.sourcing_medicine_name, quantity: order.sourcing_quantity }] : order.items).map((item, index) => <label key={`${item.name}-${index}`}>{item.quantity} × {item.name} · final unit price<input name={`unit_price_${index}`} type="number" min="0.01" step="0.01" required defaultValue={order.sourcing_medicine_name ? '' : item.unit_price} /></label>)}
          <label>Delivery fee<input name="delivery_fee" type="number" min="0" step="0.01" defaultValue="0" required /></label>
          <label>Tax amount<input name="tax_amount" type="number" min="0" step="0.01" defaultValue="0" required /></label>
          <label>Payment details/instructions<textarea name="payment_details" required minLength="3" maxLength="1000" placeholder="Payment method and instructions for the customer" /></label>
          {order.requires_pharmacist_review && <label className="storefront-consent"><input name="pharmacist_review_completed" type="checkbox" required /><span>I am the responsible pharmacist and have reviewed prescription requirements and eligibility for sale.</span></label>}
          <button className="storefront-button" disabled={busy}>{busy ? 'Issuing…' : 'Accept request & issue bill'}</button>
        </form>}
      </article>
    })}
  </section>
}

export function StorefrontChatInbox() {
  const [threads, setThreads] = useState([])
  const [replies, setReplies] = useState({})
  const [selectedThreadId, setSelectedThreadId] = useState('')
  const [incomingAlert, setIncomingAlert] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [soundEnabled, setSoundEnabled] = useState(false)
  const timer = useRef(null)
  const active = useRef(false)
  const soundEnabledRef = useRef(false)
  const audioContextRef = useRef(null)
  const seenMessageIdsRef = useRef(new Set())
  const initialLoadRef = useRef(false)
  const refreshInFlight = useRef(null)
  const lastRefreshAt = useRef(0)

  function playIncomingMessageTone() {
    const context = audioContextRef.current
    if (!soundEnabledRef.current || !context || context.state !== 'running') return
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const start = context.currentTime
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(880, start)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(start)
    oscillator.stop(start + 0.3)
  }

  async function enableSoundAlerts() {
    if (!window.AudioContext) {
      setError('This browser does not support sound alerts. Visual chat alerts will still appear.')
      return
    }
    try {
      const context = audioContextRef.current || new window.AudioContext()
      audioContextRef.current = context
      await context.resume()
      if (context.state !== 'running') throw new Error('Sound alerts could not be enabled.')
      soundEnabledRef.current = true
      setSoundEnabled(true)
      setError('')
      setMessage('Sound alerts enabled.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not enable sound alerts.')
    }
  }

  function toggleSoundAlerts() {
    if (soundEnabledRef.current) {
      soundEnabledRef.current = false
      setSoundEnabled(false)
      setMessage('Sound alerts disabled.')
      return
    }
    void enableSoundAlerts()
  }

  async function refresh() {
    if (refreshInFlight.current) return refreshInFlight.current
    lastRefreshAt.current = Date.now()
    const request = (async () => {
      try {
        const currentThreads = await apiRequest('/api/storefront/chat')
        if (active.current) {
          const currentMessageIds = new Set()
          const newCustomerMessages = []
          currentThreads.forEach((thread) => {
            thread.messages.forEach((item) => {
              const messageId = String(item.id)
              currentMessageIds.add(messageId)
              if (initialLoadRef.current && item.sender === 'customer' && !seenMessageIdsRef.current.has(messageId)) {
                newCustomerMessages.push({ threadId: thread.thread_id, messageId })
              }
            })
          })
          seenMessageIdsRef.current = currentMessageIds
          initialLoadRef.current = true
          setThreads(currentThreads)
          setError('')
          if (newCustomerMessages.length) {
            const newestMessage = newCustomerMessages[newCustomerMessages.length - 1]
            setIncomingAlert({ ...newestMessage, count: newCustomerMessages.length })
            playIncomingMessageTone()
          }
        }
        return true
      } catch (cause) {
        if (active.current) setError(cause.message)
        return false
      }
    })()
    refreshInFlight.current = request
    try {
      return await request
    } finally {
      if (refreshInFlight.current === request) refreshInFlight.current = null
    }
  }

  useEffect(() => {
    active.current = true
    async function poll() {
      if (document.visibilityState === 'visible') await refresh()
      if (active.current) {
        timer.current = window.setTimeout(poll, inboxRefreshIntervalMs)
      }
    }
    const refreshWhenActive = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefreshAt.current >= 10_000) void refresh()
    }
    window.addEventListener('focus', refreshWhenActive)
    document.addEventListener('visibilitychange', refreshWhenActive)
    void poll()
    return () => {
      active.current = false
      window.clearTimeout(timer.current)
      window.removeEventListener('focus', refreshWhenActive)
      document.removeEventListener('visibilitychange', refreshWhenActive)
    }
  }, [])

  async function reply(event, thread) {
    event.preventDefault()
    const body = replies[thread.thread_id]?.trim()
    if (!body) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest(`/api/storefront/chat/${encodeURIComponent(thread.thread_id)}`, { method: 'POST', body: { body } })
      setReplies((current) => ({ ...current, [thread.thread_id]: '' }))
      if (await refresh()) setMessage('Reply sent.')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  const selectedThread = threads.find((thread) => thread.thread_id === selectedThreadId)
  function openThread(threadId) {
    setSelectedThreadId(threadId)
    setIncomingAlert((current) => current?.threadId === threadId ? null : current)
  }
  function closeThread() {
    setSelectedThreadId('')
  }

  return <section className="storefront-admin storefront-chat-inbox">
    <div className="storefront-admin-heading"><div><p className="storefront-eyebrow">CUSTOMER SUPPORT</p><h2>Live customer chat</h2><p>Automated replies cover public medicine availability and listed prices. Other conversations appear here for your team to answer. Inbox refreshes every 5 minutes and when you return to this page.</p></div><div className="storefront-chat-inbox-actions"><button type="button" className="storefront-button secondary" aria-pressed={soundEnabled} onClick={toggleSoundAlerts}>{soundEnabled ? 'Disable sound alerts' : 'Enable sound alerts'}</button><button type="button" className="storefront-button secondary" onClick={() => void refresh()}>Refresh inbox</button></div></div>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    {incomingAlert && <div className="storefront-chat-incoming-alert" role="alert"><span>{incomingAlert.count} new customer {incomingAlert.count === 1 ? 'message' : 'messages'} received.</span><button type="button" className="storefront-link" onClick={() => openThread(incomingAlert.threadId)}>Open chat</button><button type="button" className="storefront-chat-alert-dismiss" aria-label="Dismiss chat alert" onClick={() => setIncomingAlert(null)}>×</button></div>}
    {!threads.length && !error && <div className="storefront-empty"><h3>No customer conversations yet</h3><p>Customers can start a chat from your public store at <a href="/shop" target="_blank" rel="noreferrer">/shop</a>.</p></div>}
    {!!threads.length && <div className="storefront-chat-threads">{threads.map((thread) => {
      const latestMessage = thread.messages[0]
      return <article className="storefront-chat-thread" key={thread.thread_id}>
        <div><strong>{thread.customer_email}</strong><span>Conversation · {thread.messages.length} messages</span>{latestMessage && <p>{latestMessage.body}</p>}</div>
        <button type="button" className="storefront-button secondary" onClick={() => openThread(thread.thread_id)}>Open chat</button>
      </article>
    })}</div>}
    {selectedThread && <section className="storefront-chat-window" role="dialog" aria-modal="false" aria-labelledby={`customer-chat-title-${selectedThread.thread_id}`}>
      <div className="storefront-chat-window-heading"><div><strong id={`customer-chat-title-${selectedThread.thread_id}`}>{selectedThread.customer_email}</strong><span>Customer conversation</span></div><button type="button" aria-label="Close customer chat" onClick={closeThread}>×</button></div>
      <div className="storefront-chat-list">{selectedThread.messages.slice().reverse().map((item) => <p className={item.sender === 'customer' ? 'from-customer' : item.sender === 'bot' ? 'from-bot' : ''} key={item.id}><strong>{item.sender === 'customer' ? 'Customer' : item.sender === 'bot' ? 'Store assistant' : 'Store'}:</strong> {item.body}<small>{new Date(item.created_at).toLocaleString('en-IN')}</small></p>)}</div>
      <form className="storefront-chat-form" onSubmit={(event) => void reply(event, selectedThread)}><input maxLength="1000" required value={replies[selectedThread.thread_id] || ''} onChange={(event) => setReplies((current) => ({ ...current, [selectedThread.thread_id]: event.target.value }))} placeholder="Reply about availability or store information" aria-label={`Reply to ${selectedThread.customer_email}`} /><button className="storefront-button" disabled={busy}>{busy ? 'Sending…' : 'Reply'}</button><button type="button" className="storefront-button secondary" onClick={closeThread}>Cancel</button></form>
      <p className="storefront-chat-window-note">Do not provide diagnosis, treatment, or prescription advice in chat.</p>
    </section>}
  </section>
}
