import { useEffect, useRef, useState } from 'react'
import {
  applyActionCode,
  createUserWithEmailAndPassword,
  getIdTokenResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from '@firebase/auth'
import { apiRequest, publicApiRequest } from './lib/api'
import { getIdentityPlatformErrorMessage, identityPlatformAuth, isIdentityPlatformConfigured } from './lib/identityPlatform'
import './Storefront.css'

const privacyNoticeVersion = '2026-11-09-v1'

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
  const documentText = `<!doctype html><html><meta charset="utf-8"><title>Invoice ${order.id}</title><body><h1>Electronic bill · Request #${order.id}</h1><h2>${escapeHtml(bill.store.name)}</h2><p>${escapeHtml(bill.store.address)}<br>${escapeHtml(bill.store.region)} · PIN ${escapeHtml(bill.store.postal_code)}<br>${escapeHtml(bill.store.phone)} · ${escapeHtml(bill.store.email)}</p><p>Customer: ${escapeHtml(order.customer_name)} · ${escapeHtml(order.customer_email)}<br>Delivery address: ${escapeHtml(order.delivery_address)}</p><table border="1" cellpadding="8" cellspacing="0"><thead><tr><th>Medicine</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table><p>Subtotal: ₹${escapeHtml(bill.subtotal)}<br>Delivery: ₹${escapeHtml(bill.delivery_fee)}<br>Tax: ₹${escapeHtml(bill.tax_amount)}<br><strong>Total: ₹${escapeHtml(bill.total)}</strong></p><h3>Payment details</h3><p>${escapeHtml(bill.payment_details).replace(/\n/g, '<br>')}</p><p>${escapeHtml(bill.payment_note)}</p><small>Issued ${escapeHtml(new Date(bill.issued_at).toLocaleString('en-IN'))}. Prescription medicines require pharmacist approval.</small></body></html>`
  const url = URL.createObjectURL(new Blob([documentText], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `medicine-store-invoice-${order.id}.html`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function loadCatalog(query = '', region = '', postalCode = '', aiAssist = false) {
  const body = {
    query: query.trim(),
    region: region.trim(),
    postal_code: postalCode,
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

export function CustomerStorefront() {
  const [catalog, setCatalog] = useState([])
  const [query, setQuery] = useState('')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [region, setRegion] = useState('')
  const [catalogRegion, setCatalogRegion] = useState('')
  const [postalCode, setPostalCode] = useState('')
  const [catalogPostalCode, setCatalogPostalCode] = useState('')
  const [nearbyMode, setNearbyMode] = useState(false)
  const [catalogNearby, setCatalogNearby] = useState(false)
  const [nearbyLocation, setNearbyLocation] = useState(null)
  const [catalogLocation, setCatalogLocation] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [account, setAccount] = useState(null)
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
    if (!identityPlatformAuth) return undefined
    return onAuthStateChanged(identityPlatformAuth, async (user) => {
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
        setError(cause instanceof Error ? cause.message : 'Could not verify the customer session.')
      }
    })
  }, [])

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

  async function search(event) {
    event.preventDefault()
    if (nearbyMode) {
      if (!nearbyLocation) {
        setError('Use the location button to share your location before searching nearby.')
        return
      }
      await searchNearby(nearbyLocation)
      return
    }
    const regionName = region.trim()
    const selectedPostalCode = postalCode.trim()
    if (regionName.length < 2) {
      setError('Enter your city or locality to find nearby pharmacies.')
      return
    }
    if (!/^[1-9][0-9]{5}$/.test(selectedPostalCode)) {
      setError('Enter your six-digit Indian PIN code to find nearby pharmacies.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const stores = await loadCatalog(query, regionName, selectedPostalCode, aiAssist && Boolean(account))
      setCatalog(stores)
      if (catalogNearby || selectedPostalCode !== catalogPostalCode || regionName.toLocaleLowerCase() !== catalogRegion.toLocaleLowerCase() || query.trim() !== catalogQuery) {
        setCart({})
        setCartStore('')
      }
      setCatalogNearby(false)
      setCatalogLocation(null)
      setCatalogPostalCode(selectedPostalCode)
      setCatalogRegion(regionName)
      setCatalogQuery(query.trim())
      if (!stores.length) setMessage(`No participating pharmacies are registered in ${regionName}, PIN ${selectedPostalCode}. Try another nearby region.`)
      else setMessage('')
    } catch (cause) {
      setCatalog([])
      setCatalogPostalCode('')
      setCatalogRegion('')
      setCatalogQuery('')
      setCatalogNearby(false)
      setCatalogLocation(null)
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
      setCatalogPostalCode('')
      setCatalogQuery(query.trim())
      if (!stores.length) setMessage('No participating pharmacies with registered coordinates were found within 25 km. Try a city and PIN search instead.')
      else setMessage('Showing pharmacies within 25 km, sorted by distance.')
    } catch (cause) {
      setCatalog([])
      setCatalogNearby(true)
      setCatalogLocation(location)
      setCatalogQuery(query.trim())
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setError('Location access is not supported by this browser. Search with a city and PIN code instead.')
      return
    }
    setBusy(true)
    setError('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }
        setNearbyMode(true)
        setNearbyLocation(location)
        void searchNearby(location)
      },
      (cause) => {
        setBusy(false)
        setError(cause.code === cause.PERMISSION_DENIED
          ? 'Location permission was denied. Search with a city and PIN code instead.'
          : cause.code === cause.TIMEOUT
            ? 'Could not get your location in time. Try again or search with a city and PIN code.'
            : 'Could not get your location. Search with a city and PIN code instead.')
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 },
    )
  }

  function switchToManualSearch() {
    setNearbyMode(false)
    setNearbyLocation(null)
    setCatalogNearby(false)
    setCatalogLocation(null)
    setCatalog([])
    setCatalogQuery('')
    setCatalogRegion('')
    setCatalogPostalCode('')
    setCart({})
    setCartStore('')
    setMessage('')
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
          region_postal_code: selectedStore.postal_code,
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
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (resetMode) {
        await sendPasswordResetEmail(identityPlatformAuth, email, { url: window.location.origin })
        setMessage('If this account exists, a password reset email has been sent.')
      } else if (authMode === 'sign-up') {
        const credential = await createUserWithEmailAndPassword(identityPlatformAuth, email, password)
        await sendEmailVerification(credential.user, { url: `${window.location.origin}/shop` })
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
          region_postal_code: selectedStore.postal_code,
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
    await signOut(identityPlatformAuth)
    setAccount(null)
    setOrders([])
    setAiAssist(false)
    setMessage('You are signed out.')
  }

  const cartTotal = catalog
    .find((store) => store.id === cartStore)?.medicines
    .filter((medicine) => cart[medicine.id])
    .reduce((sum, medicine) => sum + Number(medicine.price) * cart[medicine.id], 0) || 0
  const hasAvailableMatches = catalog.some((store) => store.medicines.some((medicine) => medicine.available))
  const webSearchUrl = query.trim()
    ? `https://www.google.com/search?q=${encodeURIComponent(`${query.trim()} medicine`)}`
    : ''

  return <main className="storefront-page">
    <header className="storefront-header">
      <a className="storefront-brand" href="/"><span>V+</span><span>Venkateswara Medical Store</span></a>
      <div>{account ? <><span>{account.email}</span><button type="button" className="storefront-button secondary" onClick={customerSignOut}>Sign out</button><a className="storefront-button secondary" href="/" onClick={(event) => { event.preventDefault(); void signOut(identityPlatformAuth).then(() => { window.location.assign('/') }) }}>Store owner sign in</a></> : <a className="storefront-button secondary" href="/">Store owner sign in</a>}</div>
    </header>
    <section className="storefront-hero">
      <p className="storefront-eyebrow">CUSTOMER STORE DIRECTORY</p>
      <h1>Find a listed medicine.<br /><em>Ask your local pharmacy.</em></h1>
      <p>Enter a city or locality and PIN code to compare nearby pharmacies. Choose a specific shop to order from or ask it to source a medicine.</p>
      <form className="storefront-search" onSubmit={search}>
        <input aria-label="Medicine name" value={query} onChange={(event) => { setQuery(event.target.value); if (event.target.value.trim() !== catalogQuery) { setCatalog([]); setCatalogPostalCode(''); setCatalogRegion(''); setCatalogQuery(''); setCart({}); setCartStore('') } }} placeholder="Medicine name or brand" required />
        <input aria-label="City or locality" value={region} onChange={(event) => { setRegion(event.target.value); if (event.target.value.trim().toLocaleLowerCase() !== catalogRegion.toLocaleLowerCase()) { setCatalog([]); setCatalogPostalCode(''); setCatalogRegion(''); setCatalogQuery(''); setCart({}); setCartStore('') } }} placeholder="City or locality" required={!nearbyMode} disabled={nearbyMode} minLength="2" maxLength="120" />
        <input aria-label="Six-digit PIN code" inputMode="numeric" autoComplete="postal-code" pattern="[1-9][0-9]{5}" maxLength="6" value={postalCode} onChange={(event) => { const value = event.target.value.replace(/\D/g, '').slice(0, 6); setPostalCode(value); if (value !== catalogPostalCode) { setCatalog([]); setCatalogPostalCode(''); setCatalogRegion(''); setCatalogQuery(''); setCart({}); setCartStore('') } }} placeholder="6-digit PIN code" required={!nearbyMode} disabled={nearbyMode} />
        <button className="storefront-button" disabled={busy}>{busy ? 'Searching…' : nearbyMode ? 'Search within 25 km' : 'Search pharmacies'}</button>
      </form>
      <div className="storefront-location-tools">
        {!nearbyMode
          ? <button type="button" className="storefront-button secondary" onClick={useCurrentLocation} disabled={busy}>Use my location · 25 km</button>
          : <button type="button" className="storefront-button secondary" onClick={switchToManualSearch} disabled={busy}>Use city and PIN instead</button>}
        {nearbyMode
          ? <small>Your location is used only for this search and is not saved to your account. Pharmacies without registered coordinates may not appear.</small>
          : <small>Or share your location to sort pharmacies within 25 km. Location access is optional.</small>}
      </div>
      <p className="storefront-privacy-note">Local pharmacy searches are sent in the request body, not the URL, and are not saved to your account or order history. Choosing “Search the web” sends your query to Google.</p>
      <details className="storefront-privacy-details">
        <summary>How request data and medicine safety are handled</summary>
        <p>When you submit an order or sourcing request, your name, contact details, delivery address, requested items, and any screenshot are stored with that request and shared with the pharmacy you selected so it can respond. Chat messages are also saved in the selected pharmacy conversation. Do not include symptoms, diagnoses, or unrelated health records.</p>
        <p>Search results and stock are supplied by participating pharmacies and can be out of date. Prescription medicines require pharmacist review. This service does not diagnose, recommend treatment, confirm an order, or arrange delivery or payment.</p>
      </details>
      <label className="storefront-ai-consent"><input type="checkbox" checked={aiAssist} onChange={(event) => setAiAssist(event.target.checked)} disabled={!account || busy} /><span><strong>Optional AI medicine matching</strong> — if enabled, your medicine search or chat text and up to 250 public medicine names may be processed by Google Cloud Vertex AI in the configured region to match typos and synonyms. This feature requires a verified customer sign-in and may incur Google Cloud charges for the store. Do not enter symptoms, diagnoses, or personal details. AI only matches local catalog items or classifies store-support intent for fixed replies; it does not recommend medicines or provide medical advice. {!account && <em>Sign in to enable AI assistance.</em>}</span></label>
    </section>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    {!isIdentityPlatformConfigured && <p className="storefront-alert error">Customer accounts are unavailable until Google Identity Platform is configured.</p>}
    {!account && <section className="storefront-account" id="customer-account">
      <div><p className="storefront-eyebrow">VERIFIED CUSTOMER ACCOUNT</p><h2>{authMode === 'sign-up' ? 'Create an account to request an order' : 'Sign in to request an order'}</h2><p>We require a verified email account before collecting delivery details.</p></div>
      <form onSubmit={authenticate}><label>Email<input name="email" type="email" required autoComplete="email" /></label>{!resetMode && <label>Password<input name="password" type="password" required minLength="12" autoComplete={authMode === 'sign-up' ? 'new-password' : 'current-password'} /></label>}<button className="storefront-button" disabled={busy || !isIdentityPlatformConfigured}>{busy ? 'Please wait…' : resetMode ? 'Send reset link' : authMode === 'sign-up' ? 'Create customer account' : 'Sign in'}</button>{authMode === 'sign-in' && <button type="button" className="storefront-link" onClick={() => setResetMode(!resetMode)}>{resetMode ? 'Back to sign in' : 'Forgot password?'}</button>}<button type="button" className="storefront-link" onClick={() => { setResetMode(false); setAuthMode(authMode === 'sign-up' ? 'sign-in' : 'sign-up') }}>{authMode === 'sign-up' ? 'Already registered? Sign in' : 'New customer? Create an account'}</button></form>
    </section>}
    <section className="storefront-catalog">
      {catalogQuery && !hasAvailableMatches && <div className="storefront-empty storefront-search-empty">
        <p className="storefront-eyebrow">{error ? 'LOCAL SEARCH UNAVAILABLE' : 'NO LOCAL STOCK REPORTED'}</p>
        <h2>{error ? 'We could not check pharmacy listings' : catalogNearby ? catalog.length ? `No pharmacy within 25 km reports “${catalogQuery}” in stock` : `No pharmacy with registered coordinates was found within 25 km` : catalog.length ? `No pharmacy in ${catalogRegion} (PIN ${catalogPostalCode}) reports “${catalogQuery}” in stock` : `No participating pharmacy is registered in ${catalogRegion} (PIN ${catalogPostalCode})`}</h2>
        <p>{error ? 'Search the wider web for now. Store messaging will be available again when local pharmacy search is working.' : 'Search the wider web, then choose a pharmacy in your PIN-code region to send a medicine-interest request. The store must confirm sourcing, stock, price, prescription review, and delivery.'}</p>
        <div className="storefront-search-empty-actions">
          {!error && <a className="storefront-button secondary" href={webSearchUrl} target="_blank" rel="noopener noreferrer">Search the web</a>}
          {!error && !account && <a className="storefront-button" href="#customer-account">Sign in to ask a pharmacy</a>}
        </div>
      </div>}
      {catalog.map((store) => <article className="storefront-store" key={store.id}>
        <div className="storefront-store-heading"><div><p className="storefront-eyebrow">PHARMACY · {store.region} · PIN {store.postal_code}{store.distance_km != null && <> · {store.distance_km} km away</>}</p><h2>{store.name}</h2></div><div className="storefront-store-actions">{account && <button type="button" className={`storefront-button ${cartStore === store.id ? '' : 'secondary'}`} onClick={() => chooseStore(store.id)}>{cartStore === store.id ? 'Selected pharmacy' : 'Choose this pharmacy'}</button>}<button type="button" className="storefront-button secondary" onClick={() => { setChatStore(store.id); setChatOpen(true) }}>Chat with pharmacy</button></div></div>
        {(store.address || store.phone || store.email) && <p className="storefront-store-profile">{store.address}{store.phone && <> · <a href={`tel:${encodeURIComponent(store.phone)}`}>{store.phone}</a></>}{store.email && <> · <a href={`mailto:${encodeURIComponent(store.email)}`}>{store.email}</a></>}</p>}
        {store.medicines.length ? <div className="storefront-medicines">{store.medicines.map((medicine) => <div className="storefront-medicine" key={medicine.id}>
          <div><strong>{medicine.name}</strong><span>{medicine.brand || medicine.company || medicine.category}</span>{medicine.ai_assisted && <small className="storefront-ai-match">AI-assisted name match · confirm with pharmacy</small>}<small>{medicine.available ? 'Availability reported' : 'Currently out of stock'}</small>{medicine.prescription_required && <small className="prescription-note">Prescription required · pharmacist review</small>}</div>
          <div className="storefront-medicine-actions"><strong>₹{medicine.price}</strong>{medicine.available ? <button type="button" disabled={!account || busy || cartStore !== store.id} onClick={() => addToCart(store.id, medicine.id)}>{cart[medicine.id] ? `Add another (${cart[medicine.id]})` : 'Add to request'}</button> : <button type="button" className="storefront-button secondary" disabled={!account || busy} onClick={() => openSourcingRequest(store.id, medicine.name)}>Ask this pharmacy to source</button>}</div>
        </div>)}</div> : <p className="storefront-no-match">No matching listing here. Choose this pharmacy to request that it source the medicine.</p>}
        {account && !store.medicines.some((medicine) => medicine.available) && <div className="storefront-store-order-actions"><a className="storefront-button secondary" href={webSearchUrl} target="_blank" rel="noopener noreferrer">Search the web</a><button type="button" className="storefront-button" onClick={() => openSourcingRequest(store.id)}>Request from {store.name}</button></div>}
      </article>)}
      {!catalogPostalCode && !catalogNearby && <div className="storefront-empty"><h2>Search your local pharmacies</h2><p>Enter a medicine, city or locality, and six-digit PIN code above, or share your location to find pharmacies within 25 km.</p></div>}
    </section>
    {sourcingOpen && account && catalog.length > 0 && <section className="storefront-account storefront-sourcing-request">
      <div><p className="storefront-eyebrow">MEDICINE SOURCING REQUEST</p><h2>Ask a pharmacy to source it</h2><p>Attach a web-search screenshot. The pharmacy will check availability, prescription requirements, delivery, and price. This request is not an accepted order.</p></div>
      <form onSubmit={submitSourcingRequest}>
        <label>Selected pharmacy<select name="sourcing_store" value={sourcingStore || catalog[0].id} onChange={(event) => setSourcingStore(event.target.value)}>{catalog.map((store) => <option key={store.id} value={store.id}>{store.name} · {store.region} · PIN {store.postal_code}</option>)}</select></label>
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
    {account && <section className="storefront-orders"><div className="storefront-store-heading"><div><p className="storefront-eyebrow">YOUR REQUESTS</p><h2>Order status</h2></div><button type="button" className="storefront-button secondary" onClick={() => void apiRequest('/api/customer/orders').then(setOrders).catch((cause) => setError(cause.message))}>Refresh</button></div>
      {orders.map((order) => <article className="storefront-order" key={order.id}><div><strong>{order.sourcing_medicine_name ? `${order.sourcing_quantity} × ${order.sourcing_medicine_name}` : order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}</strong><span>{order.store_name} · {order.region} · PIN {order.region_postal_code}</span><span>Request #{order.id} · {new Date(order.created_at).toLocaleString('en-IN')}</span>{order.bill && <span>Final bill total: ₹{order.bill.total}</span>}</div><div><span className={`storefront-status status-${order.status}`}>{order.status}</span>{order.bill && <button type="button" className="storefront-button secondary" onClick={() => downloadInvoice(order)}>Download electronic bill</button>}</div></article>)}
      {!orders.length && <p>No order requests yet.</p>}
    </section>}
    <footer className="storefront-legal-note">This platform does not independently verify pharmacy licences or pharmacist registrations. Store listings, stock, and prices must be confirmed by the pharmacy. It does not provide medical advice. <a href="/compliance.html">Regulatory readiness information</a></footer>
    <button className={`storefront-chat-launcher ${chatOpen ? 'is-open' : ''}`} type="button" onClick={() => setChatOpen((open) => !open)} aria-expanded={chatOpen} aria-controls="storefront-chat-widget">
      <span aria-hidden="true">{chatOpen ? '×' : '✦'}</span>{chatOpen ? 'Close chat' : 'Chat with us'}
    </button>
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

export function StorefrontAdmin() {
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
  const [orders, setOrders] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [orderScreenshots, setOrderScreenshots] = useState({})
  const knownOrderIds = useRef(null)
  const pollingOrders = useRef(false)
  const orderPollTimer = useRef(null)

  function updateOrders(currentOrders) {
    const currentIds = new Set(currentOrders.map((order) => order.id))
    if (knownOrderIds.current) {
      const newRequests = currentOrders.filter((order) => !knownOrderIds.current.has(order.id))
      if (newRequests.length) {
        setMessage(`${newRequests.length} new customer order request${newRequests.length === 1 ? '' : 's'} received.`)
      }
    }
    knownOrderIds.current = currentIds
    setOrders(currentOrders)
  }

  async function refresh() {
    try {
      const [currentSettings, currentOrders] = await Promise.all([
        apiRequest('/api/storefront/settings'),
        apiRequest('/api/orders'),
      ])
      setSettings(currentSettings)
      updateOrders(currentOrders)
    } catch (cause) {
      setError(cause.message)
      throw cause
    }
  }

  useEffect(() => {
    let active = true
    Promise.all([
      apiRequest('/api/storefront/settings'),
      apiRequest('/api/orders'),
    ]).then(([currentSettings, currentOrders]) => {
      if (!active) return
      setSettings(currentSettings)
      updateOrders(currentOrders)
    }).catch((cause) => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    pollingOrders.current = true
    async function pollOrders() {
      if (!pollingOrders.current) return
      try {
        const currentOrders = await apiRequest('/api/orders')
        if (pollingOrders.current) updateOrders(currentOrders)
      } catch (cause) {
        if (pollingOrders.current) setError(cause.message)
      } finally {
        if (pollingOrders.current) orderPollTimer.current = window.setTimeout(pollOrders, 15000)
      }
    }
    orderPollTimer.current = window.setTimeout(pollOrders, 15000)
    return () => {
      pollingOrders.current = false
      window.clearTimeout(orderPollTimer.current)
    }
  }, [])

  function captureShopCoordinates() {
    if (!navigator.geolocation) {
      setError('Location access is not supported by this browser. Enter the shop coordinates manually.')
      return
    }
    setBusy(true)
    setError('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setSettings((current) => ({
          ...current,
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        }))
        setMessage('Shop coordinates filled in. Save the profile to publish nearby search.')
        setBusy(false)
      },
      (cause) => {
        setBusy(false)
        setError(cause.code === cause.PERMISSION_DENIED
          ? 'Location permission was denied. Enter the shop coordinates manually.'
          : 'Could not get the shop location. Try again or enter the coordinates manually.')
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    )
  }

  async function saveSettings(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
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
      setMessage('Public storefront settings saved.')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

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

  return <section className="storefront-admin">
    <div className="storefront-admin-heading"><div><p className="storefront-eyebrow">OWNER ONLY</p><h2>Public store & customer requests</h2><p>Catalog visibility is controlled per medicine in Inventory. Online requests never charge a customer or reserve stock. This inbox checks for new requests every 15 seconds.</p><p className="storefront-compliance-warning" role="note">Before publishing, independently confirm the pharmacy’s current drug-sale licence and pharmacist credentials with the relevant authority. This platform does not collect or verify licences or grant government approval. <a href="/compliance.html">Review launch requirements</a>.</p><a className="storefront-button secondary" href="/shop" target="_blank" rel="noreferrer">Preview customer store</a></div><button type="button" className="storefront-button secondary" onClick={() => void refresh().catch((cause) => setError(cause.message))}>Refresh inbox</button></div>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    <form className="storefront-admin-settings" onSubmit={saveSettings}>
      <label>Shop name<input name="store_name" required maxLength="120" defaultValue={settings.store_name} key={`store-name-${settings.store_name}`} /></label>
      <label>Full shop address<input name="store_address" required minLength="8" maxLength="600" defaultValue={settings.store_address} key={`store-address-${settings.store_address}`} /></label>
      <label>City or locality<input name="region" required minLength="2" maxLength="120" defaultValue={settings.region} key={`region-${settings.region}`} placeholder="e.g. Hyderabad" /></label>
      <label>Shop PIN code<input name="postal_code" inputMode="numeric" pattern="[1-9][0-9]{5}" minLength="6" maxLength="6" required defaultValue={settings.postal_code} key={`postal-code-${settings.postal_code}`} /></label>
      <div className="storefront-coordinate-fields">
        <label>Shop latitude<input name="latitude" type="number" min="-90" max="90" step="any" defaultValue={settings.latitude ?? ''} key={`latitude-${settings.latitude}`} placeholder="e.g. 17.3850" /></label>
        <label>Shop longitude<input name="longitude" type="number" min="-180" max="180" step="any" defaultValue={settings.longitude ?? ''} key={`longitude-${settings.longitude}`} placeholder="e.g. 78.4867" /></label>
        <button type="button" className="storefront-button secondary" onClick={captureShopCoordinates} disabled={busy}>Use this device’s location</button>
        <small>Optional but required for 25 km customer discovery. Coordinates are shown only as distance; customers do not see the raw values.</small>
      </div>
      <label>Customer contact phone<input name="contact_phone" type="tel" required minLength="7" maxLength="32" defaultValue={settings.contact_phone} key={`contact-phone-${settings.contact_phone}`} /></label>
      <label>Customer contact email<input name="contact_email" type="email" required maxLength="254" defaultValue={settings.contact_email} key={`contact-email-${settings.contact_email}`} /></label>
      <label className="storefront-consent"><input name="enabled" type="checkbox" defaultChecked={settings.enabled} key={`enabled-${settings.enabled}`} /><span>Enable this store in the public customer catalog</span></label>
      <label>Order notification email<input name="notification_email" type="email" maxLength="254" defaultValue={settings.notification_email || ''} key={`email-${settings.notification_email || ''}`} placeholder="orders@your-store.example" /></label>
      <small>When enabled, customers can see your shop name, address, and contact details. Order alerts are sent to this notification email (or the contact email if blank) when SendGrid is configured.</small>
      <button className="storefront-button" disabled={busy}>Save shop profile</button>
    </form>
    <h3>Order requests</h3>
    {!orders.length && <p>No order requests.</p>}
    {orders.map((order) => <article className="storefront-admin-order" key={order.id}>
      <div className="storefront-admin-order-heading"><div><strong>Request #{order.id} · {order.customer_name}</strong><span>{order.customer_email} · {order.customer_phone}</span><span>{order.delivery_address}</span><span>{new Date(order.created_at).toLocaleString('en-IN')}</span></div><span className={`storefront-status status-${order.status}`}>{order.status}</span></div>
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
    </article>)}
  </section>
}

export function StorefrontChatInbox() {
  const [threads, setThreads] = useState([])
  const [replies, setReplies] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const timer = useRef(null)
  const active = useRef(false)

  async function refresh() {
    try {
      const currentThreads = await apiRequest('/api/storefront/chat')
      if (active.current) {
        setThreads(currentThreads)
        setError('')
      }
      return true
    } catch (cause) {
      if (active.current) setError(cause.message)
      return false
    }
  }

  useEffect(() => {
    active.current = true
    async function poll() {
      await refresh()
      if (active.current) {
        timer.current = window.setTimeout(poll, 5000)
      }
    }
    void poll()
    return () => {
      active.current = false
      window.clearTimeout(timer.current)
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

  return <section className="storefront-admin storefront-chat-inbox">
    <div className="storefront-admin-heading"><div><p className="storefront-eyebrow">CUSTOMER SUPPORT</p><h2>Live customer chat</h2><p>Automated replies cover public medicine availability and listed prices. Other conversations appear here for your team to answer.</p></div><button type="button" className="storefront-button secondary" onClick={() => void refresh()}>Refresh inbox</button></div>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    {!threads.length && !error && <div className="storefront-empty"><h3>No customer conversations yet</h3><p>Customers can start a chat from your public store at <a href="/shop" target="_blank" rel="noreferrer">/shop</a>.</p></div>}
    {threads.map((thread) => <article className="storefront-admin-order" key={thread.thread_id}>
      <div className="storefront-admin-order-heading"><div><strong>{thread.customer_email}</strong><span>Conversation · {thread.messages.length} messages</span></div></div>
      <div className="storefront-chat-list">{thread.messages.slice().reverse().map((item) => <p className={item.sender === 'customer' ? 'from-customer' : item.sender === 'bot' ? 'from-bot' : ''} key={item.id}><strong>{item.sender === 'customer' ? 'Customer' : item.sender === 'bot' ? 'Store assistant' : 'Store'}:</strong> {item.body}<small>{new Date(item.created_at).toLocaleString('en-IN')}</small></p>)}</div>
      <form className="storefront-chat-form" onSubmit={(event) => void reply(event, thread)}><input maxLength="1000" required value={replies[thread.thread_id] || ''} onChange={(event) => setReplies((current) => ({ ...current, [thread.thread_id]: event.target.value }))} placeholder="Reply about availability or store information" aria-label={`Reply to ${thread.customer_email}`} /><button className="storefront-button" disabled={busy}>{busy ? 'Sending…' : 'Reply'}</button></form>
      <small>Do not provide diagnosis, treatment, or prescription advice in chat.</small>
    </article>)}
  </section>
}
