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
import { loadFeatureSettings } from './lib/featureFlags'
import { isLocalDemoBuild, isLocalDemoMode } from './lib/localDemoMode'
import MedicineCabinet from './MedicineCabinet'
import MedicineProductImage from './MedicineProductImage'
import PhoneVerification, { PhoneOtpSignIn } from './PhoneVerification'
import { paletteOptions } from './lib/themePalettes'
import { MedicalDisclaimer, TalkToPharmacist } from './MedicalSafety'
import { FeatureAvailabilityGrid } from './FeatureAvailability'
import MedicineLabelInformation from './MedicineLabelInformation'
import ClinicVerificationApplication from './ClinicVerificationApplication'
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
  if (isLocalDemoBuild()) {
    const result = await publicApiRequest('/api/public/catalog', { method: 'POST', body })
    if (!Array.isArray(result)) throw new Error('Medicine search returned an invalid catalog. Please try again.')
    return result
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
  const offlineDemo = isLocalDemoMode()
  const [phoneVerificationOpen, setPhoneVerificationOpen] = useState(false)
  const [phoneOtpOpen, setPhoneOtpOpen] = useState(false)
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
  const [featureFlags, setFeatureFlags] = useState(null)
  const [featureFlagsError, setFeatureFlagsError] = useState('')
  const [syntheticTestMode, setSyntheticTestMode] = useState(false)
  const [aiChatConsent, setAiChatConsent] = useState(false)
  const [aiChatConsentSubject, setAiChatConsentSubject] = useState('')
  const [aiChatConsentBusy, setAiChatConsentBusy] = useState(false)
  const [aiChatDraft, setAiChatDraft] = useState('')
  const [aiChatMessages, setAiChatMessages] = useState([])
  const [aiChatStore, setAiChatStore] = useState('')
  const [aiChatBusy, setAiChatBusy] = useState(false)
  const [aiChatError, setAiChatError] = useState('')
  const [prescriptionConsent, setPrescriptionConsent] = useState(false)
  const [prescriptionConsentSubject, setPrescriptionConsentSubject] = useState('')
  const [prescriptionConsentBusy, setPrescriptionConsentBusy] = useState(false)
  const [prescriptionStore, setPrescriptionStore] = useState('')
  const [prescriptionImage, setPrescriptionImage] = useState('')
  const [prescriptionImageName, setPrescriptionImageName] = useState('')
  const [prescriptionResult, setPrescriptionResult] = useState(null)
  const [prescriptionScanBusy, setPrescriptionScanBusy] = useState(false)
  const [activePrescriptionScanId, setActivePrescriptionScanId] = useState(null)
  const [reminderConsent, setReminderConsent] = useState(false)
  const [reminderConsentSubject, setReminderConsentSubject] = useState('')
  const [reminderConsentBusy, setReminderConsentBusy] = useState(false)
  const [reminders, setReminders] = useState([])
  const [smartRefills, setSmartRefills] = useState([])
  const [reportConsent, setReportConsent] = useState(false)
  const [reportConsentSubject, setReportConsentSubject] = useState('')
  const [reportConsentBusy, setReportConsentBusy] = useState(false)
  const [reportFile, setReportFile] = useState('')
  const [reportFileName, setReportFileName] = useState('')
  const [reportCapture, setReportCapture] = useState(null)
  const [reportBusy, setReportBusy] = useState(false)
  const [medicalReports, setMedicalReports] = useState([])
  const [interactionConsent, setInteractionConsent] = useState(false)
  const [interactionConsentSubject, setInteractionConsentSubject] = useState('')
  const [interactionConsentBusy, setInteractionConsentBusy] = useState(false)
  const [interactionStore, setInteractionStore] = useState('')
  const [interactionIds, setInteractionIds] = useState([])
  const [interactionResult, setInteractionResult] = useState(null)
  const [symptomQuestions, setSymptomQuestions] = useState([])
  const [symptomStep, setSymptomStep] = useState(0)
  const [symptomAnswers, setSymptomAnswers] = useState({})
  const [symptomResult, setSymptomResult] = useState(null)
  const [agentMessage, setAgentMessage] = useState('')
  const [agentResult, setAgentResult] = useState(null)
  const [agentWorkflow, setAgentWorkflow] = useState(null)
  const [agentBusy, setAgentBusy] = useState(false)
  const searchInputRef = useRef(null)
  const aiChatInputRef = useRef(null)
  const [sourcingStore, setSourcingStore] = useState('')
  const [sourcingOpen, setSourcingOpen] = useState(false)
  const [sourcingImage, setSourcingImage] = useState('')
  const [sourcingImageName, setSourcingImageName] = useState('')
  const [capturingScreen, setCapturingScreen] = useState(false)
  const orderRefreshController = useRef(null)
  const orderRefreshLastAt = useRef(0)

  useEffect(() => {
    let active = true
    void loadFeatureSettings()
      .then(({ features, syntheticTestMode: isSyntheticTestMode }) => {
        if (active) {
          setFeatureFlags(features)
          setSyntheticTestMode(isSyntheticTestMode)
          setFeatureFlagsError('')
        }
      })
      .catch((cause) => {
        if (active) setFeatureFlagsError(cause instanceof Error ? cause.message : 'AI settings could not be loaded.')
      })
    return () => { active = false }
  }, [account?.uid])

  useEffect(() => {
    if (!account) return undefined
    let active = true
    void apiRequest('/api/customer/consents')
      .then((records) => {
        if (active) {
          setAiChatConsent(records.some((record) => record.purpose === 'ai_chat' && record.granted))
          setPrescriptionConsent(records.some((record) => record.purpose === 'prescription_scan' && record.granted))
          setReminderConsent(records.some((record) => record.purpose === 'medication_reminders' && record.granted))
          setReportConsent(records.some((record) => record.purpose === 'medical_reports' && record.granted))
          setInteractionConsent(records.some((record) => record.purpose === 'interaction_checker' && record.granted))
          setAiChatConsentSubject(account.uid)
          setPrescriptionConsentSubject(account.uid)
          setReminderConsentSubject(account.uid)
          setReportConsentSubject(account.uid)
          setInteractionConsentSubject(account.uid)
        }
      })
      .catch((cause) => {
        if (active) setAiChatError(cause instanceof Error ? cause.message : 'AI consent settings could not be loaded.')
      })
    return () => { active = false }
  }, [account])

  useEffect(() => {
    if (!account || !aiChatConsent || aiChatConsentSubject !== account.uid || !featureFlags?.ai_chat || !featureFlags?.claude_catalog_match) return
    let active = true
    apiRequest('/api/customer/ai-history')
      .then((history) => {
        if (!active) return
        setAiChatMessages(history.map((item) => ({
          id: `history-${item.id}`,
          reply: item.reply,
          why: item.why,
          products: [],
          emergency: item.emergency_stop,
          history: true,
        })))
      })
      .catch((cause) => {
        if (active) setAiChatError(cause instanceof Error ? cause.message : 'AI history could not be loaded.')
      })
    return () => { active = false }
  }, [account, aiChatConsent, aiChatConsentSubject, featureFlags])

  useEffect(() => {
    if (account) return
    setPrescriptionConsent(false)
    setPrescriptionConsentSubject('')
    setPrescriptionResult(null)
    setPrescriptionImage('')
    setActivePrescriptionScanId(null)
    setReminderConsent(false)
    setReminderConsentSubject('')
    setReminders([])
    setSmartRefills([])
    setReportConsent(false)
    setReportConsentSubject('')
    setReportCapture(null)
    setMedicalReports([])
    setInteractionConsent(false)
    setInteractionConsentSubject('')
    setInteractionIds([])
    setInteractionResult(null)
    setReportConsent(false)
    setReportConsentSubject('')
    setReportFile('')
    setReportCapture(null)
    setMedicalReports([])
    setInteractionConsent(false)
    setInteractionConsentSubject('')
  }, [account])

  useEffect(() => {
    if (!account || !reminderConsent || reminderConsentSubject !== account.uid || !featureFlags?.medication_reminders) return
    let active = true
    Promise.all([
      apiRequest('/api/customer/reminders'),
      apiRequest('/api/customer/refills'),
    ]).then(([reminderResult, refillResult]) => {
      if (active) {
        setReminders(reminderResult.reminders)
        setSmartRefills(refillResult.refills)
      }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Dose reminders could not be loaded.')
    })
    return () => { active = false }
  }, [account, reminderConsent, reminderConsentSubject, featureFlags])

  useEffect(() => {
    if (!account || !reportConsent || reportConsentSubject !== account.uid || !featureFlags?.medical_reports) return
    let active = true
    apiRequest('/api/medical-reports')
      .then((reports) => { if (active) setMedicalReports(reports) })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Reports could not be loaded.') })
    return () => { active = false }
  }, [account, reportConsent, reportConsentSubject, featureFlags])

  useEffect(() => {
    if (!featureFlags?.symptom_check) return
    let active = true
    apiRequest('/api/symptom-check/config')
      .then((result) => { if (active) setSymptomQuestions(result.questions) })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Symptom check could not be loaded.') })
    return () => { active = false }
  }, [featureFlags])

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
    if (prescriptionResult?.scan_id && storeId !== prescriptionStore) {
      setError('This prescription is attached to the pharmacy selected for the upload. Delete the scan to choose another pharmacy.')
      return
    }
    if (prescriptionResult?.scan_id) setActivePrescriptionScanId(prescriptionResult.scan_id)
    setCartStore(storeId)
    setCart((current) => ({ ...current, [medicineId]: (current[medicineId] || 0) + 1 }))
  }

  function chooseStore(storeId) {
    if (prescriptionResult?.scan_id && storeId !== prescriptionStore) {
      setError('Delete the current prescription scan before switching pharmacies.')
      return
    }
    if (cartStore && cartStore !== storeId && Object.keys(cart).length) {
      if (!window.confirm('Switch to this pharmacy? Your current cart will be cleared.')) return
      setCart({})
      setActivePrescriptionScanId(null)
    }
    setCartStore(storeId)
    setSourcingStore(storeId)
    setMessage('')
  }

  function openSourcingRequest(storeId, medicineName = query.trim()) {
    if (prescriptionResult?.scan_id && storeId !== prescriptionStore) {
      setError('Delete the current prescription scan before switching pharmacies.')
      return
    }
    const switchingStore = cartStore && cartStore !== storeId
    if (switchingStore && Object.keys(cart).length) {
      if (!window.confirm('Switch to this pharmacy? Your current cart will be cleared.')) return
    }
    if (switchingStore) {
      setCart({})
      setActivePrescriptionScanId(null)
    }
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
          prescription_scan_id: activePrescriptionScanId || undefined,
        },
      })
      setCart({})
      setActivePrescriptionScanId(null)
      setPrescriptionResult(null)
      setPrescriptionImage('')
      setPrescriptionImageName('')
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

  async function runConciergeAgent(event) {
    event.preventDefault()
    if (!account || !agentMessage.trim()) return
    setAgentBusy(true)
    setError('')
    try {
      const result = await apiRequest('/api/agent/runs', {
        method: 'POST',
        body: { session_id: `customer-${account.uid}`, message: agentMessage.trim() },
      })
      setAgentResult(result)
      setAgentWorkflow(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Agent could not start.')
    } finally {
      setAgentBusy(false)
    }
  }

  async function createConciergePlan() {
    if (!agentResult || agentResult.status === 'awaiting_human') return
    setAgentBusy(true)
    setError('')
    try {
      const result = await apiRequest('/api/agent/workflows', {
        method: 'POST',
        body: {
          session_id: `customer-${account.uid}`,
          estimated_total: 0,
          steps: [
            { number: 1, title: 'Check catalog availability', tool: 'catalog_inventory.search', tier: 1, status: 'Done' },
            { number: 2, title: 'Review allergy and interaction safety', tool: 'patient_profile.get_consent_scoped_profile', tier: 1, status: 'Next' },
            { number: 3, title: 'Approve and create order request', tool: 'orders.create_request', tier: 2, status: 'Needs approval' },
          ],
        },
      })
      setAgentWorkflow(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A plan could not be prepared.')
    } finally {
      setAgentBusy(false)
    }
  }

  async function approveConciergePlan() {
    if (!agentWorkflow) return
    setAgentBusy(true)
    setError('')
    try {
      const result = await apiRequest(`/api/agent/workflows/${agentWorkflow.workflow_id}/approve`, {
        method: 'POST',
        body: { approve: true },
      })
      setAgentWorkflow((current) => current ? { ...current, status: result.status } : current)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The plan could not be approved.')
    } finally {
      setAgentBusy(false)
    }
  }

  async function saveInteractionConsent(granted) {
    if (!account) {
      setError('Sign in before using the interaction checker.')
      document.getElementById('customer-account')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    setInteractionConsentBusy(true)
    setError('')
    try {
      await apiRequest('/api/customer/consents', {
        method: 'PUT',
        body: { purpose: 'interaction_checker', granted, notice_version: '2026-12-10-v1' },
      })
      setInteractionConsent(granted)
      setInteractionConsentSubject(account.uid)
      if (!granted) setInteractionResult(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Interaction consent could not be updated.')
    } finally {
      setInteractionConsentBusy(false)
    }
  }

  async function runInteractionCheck() {
    if (!interactionStore || interactionIds.length < 2) {
      setError('Choose at least two medicines.')
      return
    }
    setBusy(true)
    setError('')
    try {
      setInteractionResult(await apiRequest('/api/interaction-check', {
        method: 'POST',
        body: { store_id: interactionStore, medicine_ids: interactionIds },
      }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Interaction check could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  async function chooseSymptomOption(questionId, answer) {
    const nextAnswers = { ...symptomAnswers, [questionId]: answer }
    setSymptomAnswers(nextAnswers)
    if (symptomStep < symptomQuestions.length - 1) {
      setSymptomStep((step) => step + 1)
      return
    }
    try {
      const result = await apiRequest('/api/symptom-check', {
        method: 'POST',
        body: { text: Object.values(nextAnswers).join(' '), answers: nextAnswers },
      })
      setSymptomResult(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Symptom check could not be completed.')
    }
  }

  async function saveReportConsent(granted) {
    if (!account) {
      setError('Sign in before uploading a medical report.')
      document.getElementById('customer-account')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    setReportConsentBusy(true)
    setError('')
    try {
      await apiRequest('/api/customer/consents', {
        method: 'PUT',
        body: { purpose: 'medical_reports', granted, notice_version: '2026-12-09-v1' },
      })
      setReportConsent(granted)
      setReportConsentSubject(account.uid)
      if (!granted) {
        setReportFile('')
        setReportFileName('')
        setReportCapture(null)
        setMedicalReports([])
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Report consent could not be updated.')
    } finally {
      setReportConsentBusy(false)
    }
  }

  function chooseReportFile(event) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(file.type) || file.size > 8_000_000) {
      setError('Choose a PNG, JPEG, WebP, or PDF report smaller than 8 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setError('Could not read the selected report.')
        return
      }
      setReportFile(reader.result)
      setReportFileName(file.name)
      setReportCapture(null)
      setError('')
    }
    reader.onerror = () => setError('Could not read the selected report.')
    reader.readAsDataURL(file)
  }

  async function captureReport(event) {
    event.preventDefault()
    if (!account || !reportConsentActive || !reportFile) return
    setReportBusy(true)
    setError('')
    try {
      const result = await apiRequest('/api/medical-reports/capture', {
        method: 'POST',
        body: { file_data: reportFile, consent_notice_version: '2026-12-09-v1' },
      })
      if (result.error === 'not_a_medical_report') {
        setReportCapture(null)
        setError('This image was not identified as a medical report. Ask a pharmacist for help.')
        return
      }
      setReportCapture(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The report could not be read.')
    } finally {
      setReportBusy(false)
    }
  }

  async function confirmReport(event) {
    event.preventDefault()
    if (!reportCapture || !reportFile) return
    setReportBusy(true)
    setError('')
    const tests = reportCapture.sections.flatMap((section) =>
      section.tests.map((test) => ({
        section_name: section.name,
        name: test.name,
        value: test.value,
        unit: test.unit,
        reference_range: test.reference_range,
        confidence: test.confidence,
      })),
    )
    if (!tests.length) {
      setError('No confirmed test values are available to save.')
      setReportBusy(false)
      return
    }
    try {
      const form = new FormData(event.currentTarget)
      const result = await apiRequest('/api/medical-reports/confirm', {
        method: 'POST',
        body: {
          file_data: reportFile,
          report_date: form.get('report_date') || reportCapture.report_date,
          lab_name: form.get('lab_name') || reportCapture.lab_name,
          report_type: form.get('report_type') || reportCapture.report_type,
          patient_name: form.get('patient_name') || reportCapture.patient_name,
          consent_confirmed: true,
          tests,
        },
      })
      setReportCapture(null)
      setReportFile('')
      setReportFileName('')
      setMedicalReports(await apiRequest('/api/medical-reports'))
      setMessage(`Report #${result.report_id} was saved and explained after your confirmation.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Report could not be saved.')
    } finally {
      setReportBusy(false)
    }
  }

  async function saveReminderConsent(granted) {
    if (!account) {
      setError('Sign in before using dose reminders.')
      document.getElementById('customer-account')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    setReminderConsentBusy(true)
    setError('')
    try {
      await apiRequest('/api/customer/consents', {
        method: 'PUT',
        body: { purpose: 'medication_reminders', granted, notice_version: '2026-12-08-v1' },
      })
      setReminderConsent(granted)
      setReminderConsentSubject(account.uid)
      if (!granted) {
        setReminders([])
        setSmartRefills([])
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Reminder consent could not be updated.')
    } finally {
      setReminderConsentBusy(false)
    }
  }

  async function createReminder(event) {
    event.preventDefault()
    if (!account || !reminderConsentActive || !cartStore) {
      setError('Sign in, give reminder consent, and choose a pharmacy and medicine.')
      return
    }
    const form = new FormData(event.currentTarget)
    const medicineId = Number(form.get('medicine_id'))
    setBusy(true)
    setError('')
    try {
      await apiRequest('/api/customer/reminders', {
        method: 'POST',
        body: {
          store_id: cartStore,
          medicine_id: medicineId,
          period: form.get('period'),
          scheduled_time: form.get('scheduled_time'),
          quantity_remaining: Number(form.get('quantity_remaining')),
        },
      })
      const [reminderResult, refillResult] = await Promise.all([
        apiRequest('/api/customer/reminders'),
        apiRequest('/api/customer/refills'),
      ])
      setReminders(reminderResult.reminders)
      setSmartRefills(refillResult.refills)
      setMessage('Reminder saved. This is for tracking only; follow the product label and pharmacist guidance.')
      event.currentTarget.reset()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Reminder could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function markTaken(reminderId) {
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/api/customer/reminders/${reminderId}/taken`, {
        method: 'POST',
        body: { taken: true },
      })
      const [reminderResult, refillResult] = await Promise.all([
        apiRequest('/api/customer/reminders'),
        apiRequest('/api/customer/refills'),
      ])
      setReminders(reminderResult.reminders)
      setSmartRefills(refillResult.refills)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Dose could not be marked.')
    } finally {
      setBusy(false)
    }
  }

  async function saveAIChatConsent(granted) {
    if (!account) {
      setAiChatError('Sign in with a verified customer account before enabling AI catalog search.')
      document.getElementById('customer-account')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    setAiChatConsentBusy(true)
    setAiChatError('')
    try {
      await apiRequest('/api/customer/consents', {
        method: 'PUT',
        body: { purpose: 'ai_chat', granted, notice_version: '2026-12-06-v1' },
      })
      setAiChatConsent(granted)
      setAiChatConsentSubject(account.uid)
      if (!granted) setAiChatMessages([])
    } catch (cause) {
      setAiChatError(cause instanceof Error ? cause.message : 'AI consent could not be updated.')
    } finally {
      setAiChatConsentBusy(false)
    }
  }

  async function savePrescriptionConsent(granted) {
    if (!account) {
      setError('Sign in with a verified customer account before uploading a prescription.')
      document.getElementById('customer-account')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    setPrescriptionConsentBusy(true)
    setError('')
    try {
      await apiRequest('/api/customer/consents', {
        method: 'PUT',
        body: { purpose: 'prescription_scan', granted, notice_version: '2026-12-07-v1' },
      })
      setPrescriptionConsent(granted)
      setPrescriptionConsentSubject(account.uid)
      if (!granted) {
        setPrescriptionResult(null)
        setPrescriptionImage('')
        setPrescriptionImageName('')
        setActivePrescriptionScanId(null)
        if (activePrescriptionScanId) setCart({})
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prescription consent could not be updated.')
    } finally {
      setPrescriptionConsentBusy(false)
    }
  }

  function choosePrescriptionPhoto(event) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2_000_000) {
      setError('Choose a PNG, JPEG, or WebP prescription photo smaller than 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setError('Could not read the selected prescription photo.')
        return
      }
      setPrescriptionImage(reader.result)
      setPrescriptionImageName(file.name)
      setPrescriptionResult(null)
      setError('')
    }
    reader.onerror = () => setError('Could not read the selected prescription photo.')
    reader.readAsDataURL(file)
  }

  async function submitPrescriptionScan(event) {
    event.preventDefault()
    const selectedPrescriptionStore = prescriptionStore || cartStore || catalog[0]?.id || ''
    if (!account || !prescriptionConsentActive || !prescriptionImage || !selectedPrescriptionStore) {
      setError('Sign in, choose a pharmacy, provide consent, and attach a photo before uploading.')
      return
    }
    if (cartStore && cartStore !== selectedPrescriptionStore && Object.keys(cart).length) {
      if (!window.confirm('Switch to the selected pharmacy? Your current request cart will be cleared.')) return
      setCart({})
    }
    setCartStore(selectedPrescriptionStore)
    setPrescriptionStore(selectedPrescriptionStore)
    setPrescriptionScanBusy(true)
    setError('')
    try {
      const result = await apiRequest('/api/ai/scan-prescription', {
        method: 'POST',
        body: { store_id: selectedPrescriptionStore, image_data: prescriptionImage },
      })
      setPrescriptionResult(result)
      setMessage(offlineDemo
        ? 'Mock scan record created on this device. The selected image was not uploaded or saved.'
        : 'Synthetic test image saved encrypted. No AI transcription or clinical pharmacist review was performed.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prescription upload is unavailable. Try again or ask a pharmacist.')
    } finally {
      setPrescriptionScanBusy(false)
    }
  }

  async function deletePrescriptionScan() {
    const scanId = prescriptionResult?.scan_id
    if (!scanId) return
    setPrescriptionScanBusy(true)
    setError('')
    try {
      await apiRequest(`/api/customer/prescription-scans/${scanId}`, { method: 'DELETE' })
      if (activePrescriptionScanId === scanId) {
        setCart({})
        setActivePrescriptionScanId(null)
      }
      setPrescriptionResult(null)
      setPrescriptionImage('')
      setPrescriptionImageName('')
      setMessage('The unsubmitted prescription scan was deleted.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prescription scan could not be deleted.')
    } finally {
      setPrescriptionScanBusy(false)
    }
  }

  async function sendAIChat(event) {
    event.preventDefault()
    const body = aiChatDraft.trim()
    if (!body || aiChatBusy) return
    if (!account || !aiChatConsentActive || !featureFlags?.ai_chat || !featureFlags?.claude_catalog_match || !selectedAIChatStore) {
      setAiChatError('AI catalog search requires a verified customer account, explicit consent, and an enabled feature.')
      return
    }
    if (/\b(chest pain|trouble breathing|sudden weakness|severe bleeding)\b/i.test(body)) {
      setAiChatMessages((current) => [...current, {
        id: `${Date.now()}-emergency`,
        reply: 'Call emergency services now',
        why: 'Emergency words stop this assistant.',
        products: [],
        emergency: true,
      }])
      setAiChatDraft('')
      setAiChatError('')
      return
    }

    setAiChatBusy(true)
    setAiChatError('')
    try {
      const result = await apiRequest('/api/ai/chat', {
        method: 'POST',
        body: { store_id: selectedAIChatStore, message: body },
      })
      setAiChatMessages((current) => [...current, {
        id: `${Date.now()}-${current.length}`,
        question: body,
        reply: result.reply,
        why: result.why,
        products: result.products,
        emergency: result.emergency_stop,
      }])
      setAiChatDraft('')
    } catch (cause) {
      setAiChatError(cause instanceof Error ? cause.message : 'AI catalog search is unavailable. Try the regular search or contact the pharmacy.')
    } finally {
      setAiChatBusy(false)
    }
  }

  function reorderLatestRequest() {
    const latestOrder = orders[0]
    const itemName = latestOrder?.sourcing_medicine_name || latestOrder?.items?.[0]?.name
    if (!itemName) {
      setMessage('There is no previous item to search for yet.')
      return
    }
    setQuery(itemName)
    setMessage('Previous item added to search. Check current availability and choose a pharmacy before requesting it again.')
    searchInputRef.current?.focus()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function customerSignOut() {
    try {
      if (isDevAuthUser(account)) clearDevAuthSession()
      else if (identityPlatformAuth) await signOut(identityPlatformAuth)
      setAccount(null)
      setOrders([])
      setAiAssist(false)
      setAiChatConsent(false)
      setAiChatConsentSubject('')
      setAiChatMessages([])
      setReminderConsent(false)
      setReminderConsentSubject('')
      setReminders([])
      setSmartRefills([])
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
      setError(cause instanceof Error ? cause.message : isLocalDemoBuild() ? 'Could not start the mock demo session.' : 'Could not start the local development session.')
    }
  }

  async function resetMockData() {
    if (!window.confirm('Reset all synthetic demo data saved on this device?')) return
    try {
      await apiRequest('/api/demo/reset', { method: 'POST', body: {} })
      window.location.reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reset mock data.')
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
    || (isDevAuthUser(account) ? 'Venkat' : 'Customer')
  const aiChatEnabled = Boolean(featureFlags?.ai_chat && featureFlags?.claude_catalog_match)
  const aiChatConsentActive = Boolean(account && aiChatConsent && aiChatConsentSubject === account.uid)
  const prescriptionConsentActive = Boolean(account && prescriptionConsent && prescriptionConsentSubject === account.uid)
  const prescriptionScanEnabled = Boolean(
    featureFlags?.prescription_scan && (offlineDemo || syntheticTestMode),
  )
  const reminderConsentActive = Boolean(account && reminderConsent && reminderConsentSubject === account.uid)
  const reminderEnabled = Boolean(featureFlags?.medication_reminders)
  const reportConsentActive = Boolean(account && reportConsent && reportConsentSubject === account.uid)
  const reportEnabled = Boolean(featureFlags?.medical_reports)
  const interactionConsentActive = Boolean(account && interactionConsent && interactionConsentSubject === account.uid)
  const interactionEnabled = Boolean(featureFlags?.interaction_checker)
  const symptomEnabled = Boolean(featureFlags?.symptom_check)
  const selectedAIChatStore = catalog.some((store) => store.id === aiChatStore)
    ? aiChatStore
    : catalog[0]?.id || ''
  const latestOrder = orders[0]
  const latestOrderItem = latestOrder?.sourcing_medicine_name || latestOrder?.items?.[0]?.name || ''
  const greeting = account ? 'Welcome back' : 'Welcome'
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
      <div className="storefront-location-intro">
        <p className="storefront-eyebrow">YOUR LOCAL PHARMACY MARKETPLACE</p>
        <h1>Find a pharmacy<br />near <em>you.</em></h1>
        <p>Discover participating pharmacies, compare their listed products, and contact the store directly. Start by choosing the area you want to search.</p>
      </div>
      <section className="storefront-location-select" aria-label="Choose your search location">
        <p className="storefront-eyebrow">START WITH YOUR AREA</p>
        <div className="storefront-location-actions">
          <button type="button" className="storefront-button" onClick={useCurrentLocation} disabled={busy}>{busy ? 'Getting location…' : 'Use my current location'}</button>
          <button type="button" className="storefront-button secondary" onClick={() => { setShowMap(true); setError('') }} disabled={busy}>Search or pin a map location</button>
          {devAuthEnabled && <button type="button" className="storefront-button secondary" onClick={browseLocalDemo} disabled={busy}>Browse mock demo · Hyderabad</button>}
        </div>
        <form className="storefront-area-search" onSubmit={chooseArea}>
          <label htmlFor="storefront-region">Or enter a city or locality</label>
          <div><input id="storefront-region" aria-label="City or locality" value={region} onChange={(event) => setRegion(event.target.value)} placeholder="City, town, or locality" minLength="2" maxLength="120" required /><button className="storefront-button secondary" disabled={busy}>Use this area</button></div>
        </form>
        <p className="storefront-location-privacy">Location access is optional. Coordinates selected from your device or map are used only for this search and are not saved to your account. Google Maps may process place searches.</p>
        {showMap && <GoogleLocationPicker selectedLocation={nearbyMode ? nearbyLocation : null} stores={catalog} onLocationSelect={chooseMapLocation} />}
      </section>
      <div className="storefront-location-benefits" aria-label="How the marketplace works">
        <article><span>01</span><div><h2>Choose your area</h2><p>Search a city or locality, use your current location, or pin a map area.</p></div></article>
        <article><span>02</span><div><h2>Explore listed products</h2><p>Listings, availability, and prices are supplied by participating pharmacies and can change.</p></div></article>
        <article><span>03</span><div><h2>Contact the pharmacy</h2><p>Ask the store to confirm details. This marketplace does not collect online payment.</p></div></article>
      </div>
      {error && <p className="storefront-alert error" role="alert">{error}</p>}
      {message && <p className="storefront-alert" role="status">{message}</p>}
    </section>
    <footer className="storefront-footer">Pharmacy listings and prices are provided by participating stores. Confirm current availability directly with the pharmacy.</footer>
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
        {account && <><span className="storefront-customer-name" id="customer-profile">{customerName}</span>{featureFlags?.medicine_cabinet && <a className="storefront-button secondary" href="#medicine-cabinet">My cabinet</a>}{isLocalDemoMode() && <button type="button" className="storefront-button secondary" onClick={() => void resetMockData()}>Reset mock data</button>}<button type="button" className="storefront-button secondary" onClick={() => setPhoneVerificationOpen(true)}>{account.phoneNumber ? 'Phone verified' : 'Verify phone'}</button><button type="button" className="storefront-button secondary storefront-sign-out" onClick={customerSignOut}>Sign out</button></>}
        {!account && <a className="storefront-button secondary storefront-customer-signin" href="#customer-account">Customer sign in</a>}
      </div>
    </header>
    {syntheticTestMode && !offlineDemo && <div className="storefront-demo-banner" role="status">SYNTHETIC TEST ENVIRONMENT — use dummy customer, order, and medical data only. Review actions are simulations and do not authorize dispensing.</div>}
    {(catalog.some(isDemoStore) || isDevAuthUser(account)) && <div className="storefront-demo-banner" role="note">
      MOCK DEMO ONLY · Listings, account details, orders, cabinet records, and notifications are synthetic and saved only on this device. No SMS, push, payment, AI, or external OCR provider is contacted. Never use real customer information or fulfill demo requests.
    </div>}
    <section className="storefront-hero storefront-home-hero" id="storefront-home">
      <p className="storefront-eyebrow">LOCAL PHARMACY MARKETPLACE</p>
      <h1>{greeting}{account ? `, ${customerName}` : ''}.<br /><em>How can we help?</em></h1>
      <p>Search medicine listings in {locationLabel}, then confirm stock, strength, and price directly with the pharmacy.</p>
      <form className="storefront-search" onSubmit={search}>
        <div className="storefront-search-input-wrap">
          <input ref={searchInputRef} id="medicine-search-input" list="medicine-search-suggestions" aria-label="Ask AI or search medicines" autoComplete="off" placeholder={devAuthEnabled && catalog.some(isDemoStore) ? 'Ask AI or search medicines' : 'Ask AI or search medicines'} value={query} disabled={busy} onChange={(event) => { setQuery(event.target.value); if (event.target.value.trim() !== catalogQuery) clearMedicineResults() }} required />
          <datalist id="medicine-search-suggestions">{activeSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
          <button type="button" className="storefront-voice-button" disabled title="Voice input is not enabled. Search by typing instead." aria-label="Voice search not enabled">Voice · off</button>
        </div>
        <button className="storefront-button storefront-search-submit" disabled={busy || !locationSelected}>{busy ? 'Searching…' : nearbyMode ? 'Search within 25 km' : 'Search pharmacies in this area'}</button>
      </form>
      <nav className="storefront-quick-chips" aria-label="Quick actions">
        <button type="button" onClick={() => searchInputRef.current?.focus()}>Search medicines</button>
        <button type="button" onClick={() => { document.getElementById('ai-assistant')?.scrollIntoView({ behavior: 'smooth' }); aiChatInputRef.current?.focus() }}>Ask AI about listed products</button>
        <a href={account ? '#customer-orders' : '#customer-account'}>View my requests</a>
        <button type="button" onClick={() => { setChatStore(catalog[0]?.id || ''); setChatOpen(true) }}>Chat with a pharmacy</button>
      </nav>
      {activeCorrection && activeCorrection.toLocaleLowerCase() !== query.trim().toLocaleLowerCase() && <p className="storefront-medicine-correction" role="status">Possible spelling correction from local pharmacy listings: <button type="button" onClick={() => { setQuery(activeCorrection); setSuggestionFailure(null) }}>Use “{activeCorrection}”</button>. Confirm the medicine and strength with the pharmacy.</p>}
      {activeSuggestionFailure && <p className="storefront-suggestion-error" role="status">{activeSuggestionFailure}</p>}
      <details className="storefront-privacy-details">
        <summary>How request data and medicine safety are handled</summary>
        <p>Google Identity Platform manages your customer account email and any name you enter during registration. The name is shown in your signed-in customer header.</p>
        <p>When you submit an order or sourcing request, your name, contact details, delivery address, requested items, and any screenshot are stored with that request and shared with the pharmacy you selected so it can respond. Chat messages are also saved in the selected pharmacy conversation. Do not include symptoms, diagnoses, or unrelated health records.</p>
        <p>Search results and stock are supplied by participating pharmacies and can be out of date. {syntheticTestMode ? 'Prescription review actions in this staging environment are simulations only and do not authorize dispensing.' : 'Prescription medicines require an appropriately verified pharmacist review before any real dispensing.'} This service does not diagnose, recommend treatment, confirm an order, or arrange delivery or payment.</p>
      </details>
      <div className="storefront-ai-consent-group">
        <label className="storefront-ai-consent">
          <input type="checkbox" checked={aiAssist} onChange={(event) => setAiAssist(event.target.checked)} disabled={busy} />
          <span><strong>Optional AI medicine matching</strong> — uses product names to find local listings only; it does not give medical advice. If no exact match is found, matching product-name text and public listing names may be sent to Vertex AI. Product names can reveal health information. {!account && <em>Your opt-in will only be used after you sign in with a verified customer account.</em>}</span>
        </label>
        <details className="storefront-ai-consent-details">
          <summary>How AI matching uses your search</summary>
          <p>Exact local matches stay on this server. If no exact listing is found, only product-name words that match or closely resemble public listings and up to 40 listing names may be sent to Vertex AI for a second check; unmatched text is not sent. Do not enter symptoms or personal details. AI only matches a listed name, brand, or generic name, including obvious spelling errors. It never uses synonyms to suggest another product or gives medical advice. Store-support questions use fixed replies and are not sent to AI; a possible medicine name in chat follows the same opt-in matching process. This requires a verified customer sign-in and may incur Google Cloud charges.</p>
        </details>
      </div>
    </section>
    <section className="storefront-catalog" id="store-results">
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
        {(store.address || store.phone || store.email) && (
          <p className="storefront-store-profile">
            {store.address}
            {store.phone && <span> · <a href={'tel:' + encodeURIComponent(store.phone)}>{store.phone}</a></span>}
            {store.email && <span> · <a href={'mailto:' + encodeURIComponent(store.email)}>{store.email}</a></span>}
          </p>
        )}
        {store.medicines.length ? <div className="storefront-medicines">{store.medicines.map((medicine) => <div className="storefront-medicine" key={medicine.id}>
          <MedicineProductImage medicineId={medicine.id} name={medicine.name} imageUrl={medicine.image_url} imageAvailable={medicine.image_available} showCaption />
          <div className="storefront-medicine-info"><strong>{medicine.name}</strong><span>{medicine.brand || medicine.company || medicine.category}</span>{medicine.ai_assisted && <small className="storefront-ai-match">Possible listing match · check the exact product name, strength, and form with the pharmacy before requesting.</small>}<small>{medicine.available ? 'Availability reported' : 'Currently out of stock'}</small>{medicine.image_available && <small>Confirm the exact product and strength with the pharmacy; this image is store-supplied.</small>}{medicine.prescription_required && <small className="prescription-note">{syntheticTestMode ? 'Prescription test · review simulation only' : 'Prescription required · pharmacist review'}</small>}<MedicineLabelInformation information={medicine.label_information} medicineName={medicine.name} /></div>
          <div className="storefront-medicine-actions"><strong>₹{medicine.price}</strong>{medicine.available ? <button type="button" disabled={!account || busy || cartStore !== store.id} onClick={() => addToCart(store.id, medicine.id)}>{cart[medicine.id] ? `Add another (${cart[medicine.id]})` : 'Add to request'}</button> : <button type="button" className="storefront-button secondary" disabled={!account || busy} onClick={() => openSourcingRequest(store.id, medicine.name)}>Ask this pharmacy to source</button>}</div>
        </div>)}</div> : catalogQuery && !error && <p className="storefront-no-match">No matching listing here. You can ask this pharmacy to source the medicine.</p>}
        {catalogQuery && !error && account && !store.medicines.some((medicine) => medicine.available) && <div className="storefront-store-order-actions"><a className="storefront-button secondary" href={webSearchUrl} target="_blank" rel="noopener noreferrer">Search the web</a><button type="button" className="storefront-button" onClick={() => openSourcingRequest(store.id)}>Request from {store.name}</button></div>}
      </article>)}
      {!catalogQuery && !catalog.length && !busy && !error && <div className="storefront-empty"><h2>{catalogNearby ? 'No pharmacies found within 25 km' : `No pharmacies found in ${catalogRegion}`}</h2><p>Try a different location or select a nearby area.</p></div>}
    </section>
    <section className="storefront-home-grid" aria-label="Customer shortcuts">
      <article className="storefront-home-card storefront-reorder-card">
        <p className="storefront-eyebrow">REORDER SOON</p>
        <h2>{latestOrderItem ? latestOrderItem : 'Your previous requests will appear here'}</h2>
        <p>{latestOrder ? `Last requested from ${latestOrder.store_name}. Check current availability before ordering again.` : account ? 'No previous order requests found.' : 'Sign in to see items from your order history.'}</p>
        {latestOrderItem && <button type="button" className="storefront-button secondary" onClick={reorderLatestRequest}>Search for this item</button>}
      </article>
      <button type="button" className="storefront-home-card storefront-feature-card" disabled={!prescriptionScanEnabled} aria-describedby="scan-feature-status" onClick={() => {
        setPrescriptionStore(cartStore || catalog[0]?.id || '')
        document.getElementById('prescription-scan')?.scrollIntoView({ behavior: 'smooth' })
      }}>
        <span className="storefront-feature-icon" aria-hidden="true">＋</span>
        <strong>Scan your prescription</strong>
        <span id="scan-feature-status" className={`storefront-feature-status ${prescriptionScanEnabled ? 'status-in-range' : ''}`}>{prescriptionScanEnabled ? 'Available' : 'Not enabled yet'}</span>
      </button>
      <button type="button" className="storefront-home-card storefront-feature-card" disabled={!reminderEnabled} aria-describedby="refill-feature-status" onClick={() => document.getElementById('dose-reminders')?.scrollIntoView({ behavior: 'smooth' })}>
        <span className="storefront-feature-icon" aria-hidden="true">↻</span>
        <strong>Smart refills</strong>
        <span id="refill-feature-status" className={`storefront-feature-status ${reminderEnabled ? 'status-in-range' : ''}`}>{reminderEnabled ? 'Available' : 'Not enabled yet'}</span>
      </button>
      <button type="button" className="storefront-home-card storefront-feature-card" disabled={!interactionEnabled} aria-describedby="interaction-feature-status" onClick={() => document.getElementById('interaction-checker')?.scrollIntoView({ behavior: 'smooth' })}>
        <span className="storefront-feature-icon" aria-hidden="true">⌁</span>
        <strong>Interaction check</strong>
        <span id="interaction-feature-status" className={`storefront-feature-status ${interactionEnabled ? 'status-in-range' : ''}`}>{interactionEnabled ? 'Available' : 'Not enabled yet'}</span>
      </button>
      <button type="button" className="storefront-home-card storefront-feature-card storefront-pharmacist-card" onClick={() => { setChatStore(catalog[0]?.id || ''); setChatOpen(true) }}>
        <span className="storefront-feature-icon" aria-hidden="true">?</span>
        <strong>Message a pharmacy</strong>
        <span className="storefront-feature-status status-in-range">Available through store chat</span>
      </button>
    </section>
    {prescriptionScanEnabled && <section className="storefront-prescription-scan" id="prescription-scan" aria-labelledby="prescription-scan-title">
      <div><p className="storefront-eyebrow">{offlineDemo ? 'MOCK PRESCRIPTION FLOW · NOT UPLOADED' : 'SYNTHETIC PRESCRIPTION TEST · NOT CLINICAL REVIEW'}</p><h2 id="prescription-scan-title">{offlineDemo ? 'Test the prescription review flow' : 'Create a synthetic prescription test record'}</h2><p>{offlineDemo ? 'Selecting a test image creates a synthetic review record on this device only. The image is not saved, sent to a pharmacy, or reviewed.' : 'Synthetic records only. The selected test image is encrypted and shared with the selected test pharmacy to exercise the workflow; no AI extraction or clinical review occurs. Never upload real prescription images or personal health data.'}</p></div>
      {account ? <label className="storefront-ai-chat-consent">
        <input type="checkbox" checked={prescriptionConsentActive} onChange={(event) => void savePrescriptionConsent(event.target.checked)} disabled={prescriptionConsentBusy || prescriptionScanBusy} />
        <span><strong>Required consent before upload</strong> — {offlineDemo
          ? 'Mock mode stores only a synthetic review record on this device; the selected image is not uploaded or shared.'
          : 'I understand this is a synthetic test only. The test image is stored encrypted and shared with the selected test pharmacy, but it is not clinically reviewed and cannot authorize dispensing. No AI model receives or transcribes it. Do not use real or another person’s prescription.'}</span>
      </label> : <p className="storefront-chat-widget-note">Sign in with a verified customer account before giving consent or uploading a prescription.</p>}
      <form className="storefront-prescription-scan-form" onSubmit={(event) => void submitPrescriptionScan(event)}>
        <label>Choose pharmacy
          <select value={prescriptionStore || cartStore || catalog[0]?.id || ''} onChange={(event) => setPrescriptionStore(event.target.value)} required disabled={!catalog.length || prescriptionScanBusy}>
            {catalog.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>
        <label>{offlineDemo ? 'Select a test image (not uploaded)' : 'Synthetic test image'}
          <input type="file" accept="image/png,image/jpeg,image/webp" capture="environment" onChange={choosePrescriptionPhoto} disabled={!account || !prescriptionConsentActive || prescriptionScanBusy} />
        </label>
        {prescriptionImage && <div className="storefront-prescription-preview"><img src={prescriptionImage} alt={`Selected prescription photo: ${prescriptionImageName}`} /><span>{prescriptionImageName}</span></div>}
        <button className="storefront-button" disabled={!account || !prescriptionConsentActive || !prescriptionImage || prescriptionScanBusy}>{prescriptionScanBusy ? offlineDemo ? 'Saving mock record…' : 'Saving test image…' : offlineDemo ? 'Create mock review record' : 'Create synthetic test record'}</button>
      </form>
      {prescriptionResult && <div className="storefront-prescription-results">
        <h3>{offlineDemo ? 'Mock review record created' : 'Synthetic test record created'}</h3>
        <p><strong>Why am I seeing this?</strong> {offlineDemo
          ? 'This fixture record lets you test the review screen. The selected image was not saved, sent to a pharmacy, or processed.'
          : 'This encrypted test image exercises storage and display only. It is not sent to an AI service or clinically reviewed, and no pharmacist credentials are verified.'}</p>
        <p>{offlineDemo ? 'This synthetic review record does not change an order or involve a pharmacist.' : 'This simulation does not verify a pharmacist, authorize dispensing, or change real-world eligibility. Do not use it to fulfill an order.'}</p>
        <button type="button" className="storefront-button secondary" onClick={() => { document.getElementById('store-results')?.scrollIntoView({ behavior: 'smooth' }); searchInputRef.current?.focus() }}>Browse this pharmacy’s catalog</button>
        <button type="button" className="storefront-button secondary" onClick={() => void deletePrescriptionScan()} disabled={prescriptionScanBusy}>{offlineDemo ? 'Delete mock review record' : 'Delete unsubmitted photo'}</button>
      </div>}
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(prescriptionStore || catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
    </section>}
    {reminderEnabled && <section className="storefront-dose-reminders" id="dose-reminders" aria-labelledby="dose-reminders-title">
      <div><p className="storefront-eyebrow">TODAY’S DOSES · SMART REFILLS</p><h2 id="dose-reminders-title">Dose reminders</h2><p>Use these reminders only to track the product label or instructions supplied by your pharmacist. No dose or treatment advice is generated here.</p></div>
      {account ? <label className="storefront-ai-chat-consent">
        <input type="checkbox" checked={reminderConsentActive} onChange={(event) => void saveReminderConsent(event.target.checked)} disabled={reminderConsentBusy || busy} />
        <span><strong>Optional reminder consent</strong> — store reminder times, the selected catalog medicine, remaining quantity you enter, and taken marks for this account. Data is visible only to you and can be revoked.</span>
      </label> : <p className="storefront-chat-widget-note">Sign in with a verified customer account before saving reminders.</p>}
      {reminderConsentActive && <><form className="storefront-reminder-form" onSubmit={createReminder}>
        <label>Medicine
          <select name="medicine_id" required disabled={busy}>
            <option value="">Choose a listed medicine</option>
            {(catalog.find((store) => store.id === cartStore)?.medicines || catalog[0]?.medicines || []).map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name}</option>)}
          </select>
        </label>
        <label>Period<select name="period" required><option value="morning">Morning</option><option value="afternoon">Afternoon</option><option value="night">Night</option></select></label>
        <label>Time<input name="scheduled_time" type="time" required /></label>
        <label>Quantity currently available<input name="quantity_remaining" type="number" min="0" max="100000" defaultValue="0" required /></label>
        <button className="storefront-button" disabled={busy}>{busy ? 'Saving…' : 'Add reminder'}</button>
      </form>
      <div className="storefront-dose-groups">
        {['morning', 'afternoon', 'night'].map((period) => <article key={period}>
          <h3>{period[0].toUpperCase() + period.slice(1)}</h3>
          {reminders.filter((reminder) => reminder.period === period).map((reminder) => <div className="storefront-dose-row" key={reminder.id}>
            <div><strong>{reminder.medicine_name}</strong><span>{reminder.scheduled_time}</span></div>
            <span className={`storefront-feature-status ${reminder.status === 'Taken' ? 'status-in-range' : ''}`}>{reminder.status}</span>
            {reminder.status !== 'Taken' && <button type="button" className="storefront-button secondary" disabled={busy} onClick={() => void markTaken(reminder.id)}>Mark taken</button>}
          </div>)}
          {!reminders.some((reminder) => reminder.period === period) && <p className="storefront-chat-widget-note">No doses scheduled.</p>}
        </article>)}
      </div>
      {smartRefills.length > 0 && <div className="storefront-refill-list">
        <h3>Refill estimates</h3>
        {smartRefills.map((refill) => <article key={refill.medicine_id}>
          <div><strong>{refill.medicine_name}</strong><span>{refill.runs_out_in_days} days estimated remaining</span></div>
          <p><strong>Why am I seeing this?</strong> {refill.why}</p>
          {refill.previous_order_id && <button type="button" className="storefront-button secondary" onClick={() => {
            setQuery(refill.medicine_name)
            searchInputRef.current?.focus()
          }}>Search for reorder</button>}
        </article>)}
      </div>}</>}
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
    </section>}
    {interactionEnabled && <section className="storefront-interaction-checker" id="interaction-checker" aria-labelledby="interaction-checker-title">
      <div><p className="storefront-eyebrow">MEDICINE INTERACTION CHECK</p><h2 id="interaction-checker-title">Check selected medicines</h2><p>Catalog autocomplete is limited to one pharmacy. This feature does not approve combinations unless a licensed interaction database is configured.</p></div>
      {account ? <label className="storefront-ai-chat-consent">
        <input type="checkbox" checked={interactionConsentActive} onChange={(event) => void saveInteractionConsent(event.target.checked)} disabled={interactionConsentBusy || busy} />
        <span><strong>Optional interaction-check consent</strong> — selected catalog medicine IDs may be checked against the configured licensed database.</span>
      </label> : <p className="storefront-chat-widget-note">Sign in before using the interaction checker.</p>}
      {interactionConsentActive && <><label>Pharmacy
        <select value={interactionStore || cartStore || catalog[0]?.id || ''} onChange={(event) => setInteractionStore(event.target.value)}>
          {catalog.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
      </label>
      <div className="storefront-interaction-chips">
        {(catalog.find((store) => store.id === (interactionStore || cartStore || catalog[0]?.id))?.medicines || []).map((medicine) => <button type="button" key={medicine.id} className={interactionIds.includes(medicine.id) ? 'is-selected' : ''} aria-pressed={interactionIds.includes(medicine.id)} onClick={() => setInteractionIds((current) => current.includes(medicine.id) ? current.filter((id) => id !== medicine.id) : current.length < 10 ? [...current, medicine.id] : current)}>
          {medicine.name}
        </button>)}
        {!catalog.length && <p className="storefront-chat-widget-note">Search and choose a pharmacy first.</p>}
      </div>
      <button type="button" className="storefront-button" disabled={busy || interactionIds.length < 2} onClick={() => void runInteractionCheck()}>{busy ? 'Checking…' : 'Check interactions'}</button>
      {interactionResult && <div className="storefront-interaction-results">
        <p><strong>Why am I seeing this?</strong> {interactionResult.why}</p>
        {interactionResult.pairs.map((pair, index) => <article key={`${pair.left}-${pair.right}-${index}`}><strong>{pair.left} + {pair.right}</strong><span className="storefront-feature-status">{pair.status}</span><p>{pair.message}</p></article>)}
      </div>}</>}
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(interactionStore || catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
    </section>}
    {symptomEnabled && <section className="storefront-symptom-check" id="symptom-check" aria-labelledby="symptom-check-title">
      <div className="storefront-emergency-fixed" role="alert">Emergency warning: if you have chest pain, trouble breathing, sudden weakness, or severe bleeding, call emergency services now.</div>
      <p className="storefront-eyebrow">SYMPTOM CHECK · 5 QUESTIONS</p><h2 id="symptom-check-title">How are you feeling?</h2>
      {symptomResult ? <div className="storefront-symptom-result" role="status"><strong>{symptomResult.reply}</strong>{symptomResult.emergency_stop && <button type="button" className="storefront-button danger" onClick={() => window.open('tel:112', '_self')}>Call emergency services now</button>}<button type="button" className="storefront-button secondary" onClick={() => { setSymptomResult(null); setSymptomStep(0); setSymptomAnswers({}) }}>Start again</button></div> : symptomQuestions.length ? <div className="storefront-symptom-question">
        <div className="storefront-symptom-progress"><span style={{ width: `${((symptomStep + 1) / symptomQuestions.length) * 100}%` }} /></div>
        <h3>{symptomQuestions[symptomStep]?.prompt}</h3>
        <div className="storefront-symptom-options">{symptomQuestions[symptomStep]?.options.map((option) => <button type="button" key={option} onClick={() => void chooseSymptomOption(symptomQuestions[symptomStep].id, option)}>{option}</button>)}</div>
      </div> : <p className="storefront-chat-widget-note">Loading the configured questions…</p>}
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
    </section>}
    {reportEnabled && <section className="storefront-medical-reports" id="medical-reports" aria-labelledby="medical-reports-title">
      <div><p className="storefront-eyebrow">MEDICAL REPORTS · CHECK THEN CONFIRM</p><h2 id="medical-reports-title">My reports</h2><p>Capture a printed report, review transcription, and confirm it before anything is saved or explained.</p></div>
      {account ? <label className="storefront-ai-chat-consent">
        <input type="checkbox" checked={reportConsentActive} onChange={(event) => void saveReportConsent(event.target.checked)} disabled={reportConsentBusy || reportBusy} />
        <span><strong>Required consent before report capture</strong> — {offlineDemo
          ? 'Mock mode returns fixture text only. The selected file is not uploaded, saved, or interpreted.'
          : 'Use this only for reports you are authorized to upload. Originals are encrypted; unconfirmed captures are not saved.'}</span>
      </label> : <p className="storefront-chat-widget-note">Sign in before uploading a medical report.</p>}
      {reportConsentActive && <><form className="storefront-report-form" onSubmit={captureReport}>
        <label>Report image or PDF<input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={chooseReportFile} disabled={reportBusy} /></label>
        {reportFile && <p>Selected: {reportFileName}</p>}
        <button className="storefront-button" disabled={!reportFile || reportBusy}>{reportBusy ? 'Reading…' : 'Read report'}</button>
      </form>
      {reportCapture && <form className="storefront-report-confirm" onSubmit={confirmReport}>
        <h3>Review before confirming</h3>
        <p><strong>Why am I seeing this?</strong> {offlineDemo
          ? 'These are synthetic fixture fields for UI testing only. No file was processed and the values have no clinical meaning.'
          : 'The AI transcribed printed text only. Compare each value with the original report before confirmation.'}</p>
        <label>Patient name<input name="patient_name" defaultValue={reportCapture.patient_name || ''} /></label>
        <label>Report date<input name="report_date" defaultValue={reportCapture.report_date || ''} /></label>
        <label>Lab name<input name="lab_name" defaultValue={reportCapture.lab_name || ''} /></label>
        <label>Report type<input name="report_type" defaultValue={reportCapture.report_type || ''} /></label>
        {reportCapture.sections.map((section, sectionIndex) => <section key={`${section.name || 'section'}-${sectionIndex}`}>
          <h4>{section.name || 'Report values'}</h4>
          {section.tests.map((test, testIndex) => <div className="storefront-report-test" key={`${test.name || 'test'}-${testIndex}`}>
            <strong>{test.name || 'Unnamed test'}</strong>
            <span>{test.value || 'Unclear'} {test.unit || ''}</span>
            <span>Printed range: {test.reference_range || 'No data found'}</span>
            <span className={`storefront-feature-status ${test.status === 'in_range' ? 'status-in-range' : ''}`}>{test.status ? test.status.replace('_', ' ') : 'Review'}</span>
          </div>)}
        </section>)}
        <label className="storefront-consent"><input type="checkbox" required /><span>I reviewed the transcription and consent to encrypt and save it.</span></label>
        <button className="storefront-button" disabled={reportBusy}>{reportBusy ? 'Saving…' : 'Confirm and create report'}</button>
      </form>}
      <div className="storefront-report-list">
        {medicalReports.map((report) => <article key={report.id}>
          <div><strong>{report.report_type || 'Medical report'}</strong><span>{report.lab_name || 'Lab not identified'} · {report.report_date || 'Date unclear'}</span></div>
          <span className="storefront-feature-status status-in-range">{report.status}</span>
          {report.summary && <p>{report.summary}</p>}
        </article>)}
        {!medicalReports.length && <p className="storefront-chat-widget-note">No saved reports yet.</p>}
      </div></>}
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
    </section>}
    {featureFlags?.agent_platform && <section className="storefront-agent-platform" id="agent-platform" aria-labelledby="agent-platform-title">
      <div><p className="storefront-eyebrow">AI CONCIERGE · APPROVAL REQUIRED</p><h2 id="agent-platform-title">Ask the pharmacy agent</h2><p>Tier 1 reads run automatically. Reversible actions pause for your tap. Sensitive actions require your approval and pharmacist approval.</p></div>
      <form className="storefront-agent-form" onSubmit={runConciergeAgent}>
        <input value={agentMessage} onChange={(event) => setAgentMessage(event.target.value)} maxLength="1000" placeholder="Example: Check stock and prepare a refill plan" disabled={!account || agentBusy} />
        <button className="storefront-button" disabled={!account || !agentMessage.trim() || agentBusy}>{agentBusy ? 'Working…' : 'Ask agent'}</button>
      </form>
      {agentResult && <div className="storefront-agent-result" role="status">
        <div><strong>{agentResult.reply}</strong><span>Route: {agentResult.route} · Confidence: {Math.round(agentResult.confidence * 100)}%</span></div>
        {agentResult.trace_id && <small>Trace: {agentResult.trace_id}</small>}
        {agentResult.status !== 'awaiting_human' && <button type="button" className="storefront-button secondary" onClick={() => void createConciergePlan()} disabled={agentBusy}>Create approval plan</button>}
      </div>}
      {agentWorkflow && <div className="storefront-agent-plan">
        <h3>Visible action plan</h3>
        {agentWorkflow.plan.steps.map((step) => <article key={step.number}>
          <span>{step.number}</span><div><strong>{step.title}</strong><small>{step.tool} · Tier {step.tier} · {step.status}</small></div>
        </article>)}
        <p><strong>Estimated total:</strong> ₹{agentWorkflow.estimated_total}</p>
        <div className="storefront-agent-plan-actions">
          {agentWorkflow.status === 'awaiting_approval' && <button type="button" className="storefront-button" onClick={() => void approveConciergePlan()} disabled={agentBusy}>Approve plan</button>}
          {agentWorkflow.status === 'approved' && <span className="storefront-feature-status status-in-range">Customer approved · execution paused until fulfillment checks</span>}
          <button type="button" className="storefront-button secondary" onClick={() => setAgentWorkflow(null)}>Cancel plan</button>
        </div>
      </div>}
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
    </section>}
    <section className="storefront-advanced-care" id="advanced-care" aria-labelledby="advanced-care-title">
      <div><p className="storefront-eyebrow">ADVANCED CARE</p><h2 id="advanced-care-title">Family health, safety and support</h2><p>Optional modules are available only when enabled by the server and require your consent where health data is stored.</p></div>
      <FeatureAvailabilityGrid audience="customer" features={featureFlags} error={featureFlagsError} />
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
    </section>
    <section className="storefront-ai-assistant" id="ai-assistant" aria-labelledby="ai-assistant-title">
      <div className="storefront-ai-assistant-heading">
        <div><p className="storefront-eyebrow">CATALOG-ONLY ASSISTANT</p><h2 id="ai-assistant-title">Ask about listed products</h2><p>Matches come only from the selected pharmacy’s public catalog. This assistant cannot assess symptoms or advise medicine use.</p></div>
        <span className={`storefront-feature-status ${aiChatEnabled ? 'status-in-range' : ''}`}>{aiChatEnabled ? 'Available' : 'Disabled by feature flag'}</span>
      </div>
      {featureFlagsError && <p className="storefront-alert error" role="status">{featureFlagsError} Standard medicine search and pharmacy chat remain available.</p>}
      {!featureFlagsError && featureFlags === null && <p className="storefront-chat-widget-note" role="status">Checking AI feature availability…</p>}
      {account && <label className="storefront-ai-chat-consent">
        <input type="checkbox" checked={aiChatConsentActive} onChange={(event) => void saveAIChatConsent(event.target.checked)} disabled={!aiChatEnabled || aiChatConsentBusy} />
        <span><strong>Optional AI catalog search consent</strong> — if enabled, only matching medicine-name words and this pharmacy’s public product listings are sent to Claude. Your prompt is not saved by this feature. Don’t include symptoms or personal details.</span>
      </label>}
      {!account && <p className="storefront-chat-widget-note">Sign in with a verified customer account and opt in before using AI catalog search.</p>}
      {aiChatError && <p className="storefront-alert error" role="alert">{aiChatError}</p>}
      <div className="storefront-ai-chat-messages" aria-live="polite">
        {!aiChatMessages.length && <p className="from-bot">Ask about a product name or strength listed by a participating pharmacy. If there is no catalog match, the assistant will say “No data found.”</p>}
        {aiChatMessages.map((item) => <article className={item.emergency ? 'storefront-ai-chat-message is-emergency' : 'storefront-ai-chat-message'} key={item.id}>
          {item.question && <p className="storefront-ai-chat-question"><strong>You:</strong> {item.question}</p>}
          {!item.emergency && <p>{item.reply}</p>}
          {item.why && <small><strong>Why am I seeing this?</strong> {item.why}</small>}
          {item.products?.map((product) => <div className="storefront-ai-product" key={product.id}>
            <div><strong>{product.name}</strong><span className={`storefront-stock-tag ${product.available ? 'is-available' : 'is-low'}`}>{product.available ? 'In stock' : 'Out of stock'}</span>{product.prescription_required && <small>{syntheticTestMode ? 'Prescription test · review simulation only' : 'Prescription required · pharmacist review'}</small>}</div>
            <strong>₹{product.price}</strong>
            <button type="button" className="storefront-button secondary" disabled={!account || !product.available || cartStore !== selectedAIChatStore} onClick={() => addToCart(selectedAIChatStore, product.id)}>{cartStore === selectedAIChatStore ? 'Add to request' : 'Choose pharmacy first'}</button>
          </div>)}
          {item.emergency && <p className="storefront-emergency-banner" role="alert">Call emergency services now</p>}
        </article>)}
      </div>
      <form className="storefront-ai-chat-form" onSubmit={sendAIChat}>
        <input ref={aiChatInputRef} aria-label="Ask about a listed product" maxLength="500" value={aiChatDraft} onChange={(event) => setAiChatDraft(event.target.value)} placeholder="Ask about a product name or strength" disabled={!aiChatEnabled || !account || !aiChatConsentActive || aiChatBusy} />
        <button type="button" className="storefront-button secondary" disabled title="Voice input is not enabled. Search by typing instead." aria-label="Voice input not enabled">Voice · off</button>
        <button className="storefront-button" disabled={!aiChatEnabled || !account || !aiChatConsentActive || !selectedAIChatStore || aiChatBusy}>{aiChatBusy ? 'Checking…' : 'Ask AI'}</button>
      </form>
      {catalog.length > 0 && <div className="storefront-ai-chat-pharmacy">
        <label htmlFor="ai-chat-store">Pharmacy catalog</label>
        <select id="ai-chat-store" value={selectedAIChatStore} onChange={(event) => setAiChatStore(event.target.value)}>
          {catalog.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
        <button type="button" className="storefront-button secondary" onClick={() => chooseStore(selectedAIChatStore)} disabled={!selectedAIChatStore || cartStore === selectedAIChatStore}>Choose this pharmacy</button>
      </div>}
      <div className="storefront-ai-chat-safety"><MedicalDisclaimer /><TalkToPharmacist onClick={() => { setChatStore(selectedAIChatStore || catalog[0]?.id || ''); setChatOpen(true) }} disabled={!catalog.length} /></div>
      <p className="storefront-chat-widget-note">AI replies stay in this page session and are not retained after you leave. Confirm any product details with the pharmacy; the assistant does not recommend treatment or substitutions.</p>
    </section>
    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    {!isIdentityPlatformConfigured && !devAuthEnabled && <p className="storefront-alert error">Customer accounts are unavailable until Google Identity Platform is configured.</p>}
    {!account && <section className="storefront-account" id="customer-account">
      <div><p className="storefront-eyebrow">CUSTOMER ACCOUNT</p><h2>{authMode === 'sign-up' ? 'Create an account to request an order' : 'Sign in to request an order'}</h2><p>Browse pharmacies and listed medicines without signing in. Sign in with your customer email to send an order or sourcing request. {devAuthEnabled && 'Mock sign-in uses a synthetic account only.'}</p></div>
      <form onSubmit={authenticate}>{authMode === 'sign-up' && <label>Full name<input name="display_name" type="text" required maxLength="100" autoComplete="name" /><small>Saved to your Google Identity Platform profile and shown in your customer header.</small></label>}<label>Email<input name="email" type="email" required autoComplete="email" /></label>{!resetMode && <label>Password<input name="password" type="password" required minLength="12" autoComplete={authMode === 'sign-up' ? 'new-password' : 'current-password'} /></label>}<button className="storefront-button" disabled={busy || !isIdentityPlatformConfigured}>{busy ? 'Please wait…' : resetMode ? 'Send reset link' : authMode === 'sign-up' ? 'Create customer account' : 'Sign in'}</button>{authMode === 'sign-in' && <button type="button" className="storefront-link" onClick={() => setResetMode(!resetMode)}>{resetMode ? 'Back to sign in' : 'Forgot password?'}</button>}<button type="button" className="storefront-link" onClick={() => { setResetMode(false); setAuthMode(authMode === 'sign-up' ? 'sign-in' : 'sign-up') }}>{authMode === 'sign-up' ? 'Already registered? Sign in' : 'New customer? Create an account'}</button></form>
      {authMode === 'sign-in' && !resetMode && <button type="button" className="storefront-link" onClick={() => setPhoneOtpOpen(true)} disabled={!isIdentityPlatformConfigured}>Sign in with phone OTP</button>}
      {devAuthEnabled && <div className="storefront-dev-auth"><p className="storefront-alert" role="note">Synthetic demo sign-in only. No real account or external provider is used.</p><button type="button" className="storefront-button secondary" onClick={continueAsDevelopmentCustomer} disabled={busy}>Continue as mock customer</button></div>}
    </section>}
    {account && featureFlags?.medicine_cabinet && <MedicineCabinet />}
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
    {account && Boolean(Object.keys(cart).length) && <section className="storefront-account" id="customer-cart">
      <div><p className="storefront-eyebrow">ORDER REQUEST · NO PAYMENT</p><h2>Send a request to the selected store</h2><p>Estimated item total ₹{cartTotal.toFixed(2)}. The store must verify stock, price, and any prescription before confirming.</p></div>
      <form onSubmit={submitOrder}><label>Full name<input name="name" required maxLength="100" /></label><label>Phone<input name="phone" type="tel" required minLength="7" maxLength="32" /></label><label>Delivery address<textarea name="address" required minLength="8" maxLength="600" /></label><label className="storefront-consent"><input name="privacy_notice" type="checkbox" required /><span>I understand my contact, address, and requested items will be shared with this store to respond to my request ({privacyNoticeVersion}).</span></label><button className="storefront-button" disabled={busy}>{busy ? 'Sending…' : 'Submit order request'}</button><small>Prescription-required items are never automatically approved. No online payment or delivery is arranged by this request.</small></form>
    </section>}
    {account && <section className="storefront-orders" id="customer-orders"><div className="storefront-store-heading"><div><p className="storefront-eyebrow">YOUR REQUESTS</p><h2>Order status</h2><p className="storefront-refresh-note">Updates every 5 minutes and when you return to this page.</p></div><button type="button" className="storefront-button secondary" onClick={() => void refreshCustomerOrders()}>Refresh</button></div>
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
          ? syntheticTestMode ? 'This synthetic request is in a test review state. Any pharmacist-review action is simulated and does not authorize dispensing.' : 'The pharmacy is reviewing your request and checking availability. Prescription-required items need pharmacist review.'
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
    <nav className="storefront-mobile-nav" aria-label="Customer navigation">
      <a href="#storefront-home"><span aria-hidden="true">⌂</span>Home</a>
      <button type="button" disabled={!prescriptionScanEnabled} onClick={() => {
        setPrescriptionStore(cartStore || catalog[0]?.id || '')
        document.getElementById('prescription-scan')?.scrollIntoView({ behavior: 'smooth' })
      }} aria-label={prescriptionScanEnabled ? 'Scan prescription' : 'Scan prescription, not enabled yet'}><span aria-hidden="true">▣</span>Scan</button>
      <button type="button" onClick={() => {
        const cartSection = document.getElementById('customer-cart')
        if (cartSection) cartSection.scrollIntoView({ behavior: 'smooth' })
        else {
          setMessage('Your request cart is empty. Search a listed medicine and add it to a request.')
          document.getElementById('store-results')?.scrollIntoView({ behavior: 'smooth' })
        }
      }}><span aria-hidden="true">▤</span>Cart{Object.keys(cart).length > 0 && <small>{Object.values(cart).reduce((sum, quantity) => sum + quantity, 0)}</small>}</button>
      <a href={account ? '#customer-profile' : '#customer-account'}><span aria-hidden="true">◉</span>Profile</a>
    </nav>
    {phoneVerificationOpen && account && <PhoneVerification user={account} onClose={() => setPhoneVerificationOpen(false)} />}
    {phoneOtpOpen && !account && <PhoneOtpSignIn onClose={() => setPhoneOtpOpen(false)} onSuccess={() => setPhoneOtpOpen(false)} />}
  </main>
}

export function StorefrontProfile() {
  const offlineDemo = isLocalDemoMode()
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
        {offlineDemo && <p className="storefront-alert" role="note">MOCK DEMO ONLY. Profile changes are synthetic and saved only on this device.</p>}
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
      <small>When enabled, customers can see your shop name, address, and contact details. New requests appear in the owner dashboard. Development defaults to local-only delivery; production can send a minimal email alert when SendGrid is configured. SMS and remote push are not configured.</small>
      <button className="storefront-button" disabled={busy}>{offlineDemo ? busy ? 'Saving mock profile…' : 'Save mock profile' : busy ? 'Saving…' : 'Save shop profile'}</button>
    </form> : <p className="storefront-profile-loading" role="status">Loading store profile…</p>}
    <ClinicVerificationApplication />
  </section>
}

export function StorefrontAdmin() {
  const offlineDemo = isLocalDemoMode()
  const [syntheticTestMode, setSyntheticTestMode] = useState(false)
  const [orders, setOrders] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [orderScreenshots, setOrderScreenshots] = useState({})
  const [prescriptionPhotos, setPrescriptionPhotos] = useState({})
  const [prescriptionAudits, setPrescriptionAudits] = useState({})
  const [editingPrescriptionOrderId, setEditingPrescriptionOrderId] = useState(null)
  const [prescriptionQueue, setPrescriptionQueue] = useState([])
  const [prescriptionFeatureState, setPrescriptionFeatureState] = useState('checking')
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
    void loadPrescriptionQueue()
  }, [])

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

  async function togglePrescriptionPhoto(order) {
    if (prescriptionPhotos[order.id]) {
      setPrescriptionPhotos((current) => {
        const next = { ...current }
        delete next[order.id]
        return next
      })
      return
    }
    setError('')
    try {
      const result = await apiRequest(`/api/orders/${order.id}/prescription`)
      setPrescriptionPhotos((current) => ({ ...current, [order.id]: result }))
    } catch (cause) {
      setError(cause.message)
    }
  }

  async function togglePrescriptionAudit(order) {
    if (prescriptionAudits[order.id]) {
      setPrescriptionAudits((current) => {
        const next = { ...current }
        delete next[order.id]
        return next
      })
      return
    }
    setError('')
    try {
      const events = await apiRequest(`/api/orders/${order.id}/prescription-audit`)
      setPrescriptionAudits((current) => ({ ...current, [order.id]: events }))
    } catch (cause) {
      setError(cause.message)
    }
  }

  async function loadPrescriptionQueue() {
    setError('')
    setPrescriptionFeatureState('checking')
    try {
      const { features, syntheticTestMode: isSyntheticTestMode } = await loadFeatureSettings()
      setSyntheticTestMode(isSyntheticTestMode)
      if (!features.prescription_scan) {
        setPrescriptionQueue([])
        setPrescriptionFeatureState('disabled')
        return
      }
      setPrescriptionQueue(await apiRequest('/api/prescription-reviews'))
      setPrescriptionFeatureState('enabled')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load prescription review settings.')
      setPrescriptionQueue([])
      setPrescriptionFeatureState('error')
    }
  }

  async function decidePrescriptionReview(scanId, decision) {
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/api/prescription-reviews/${scanId}`, {
        method: 'PATCH',
        body: { decision },
      })
      const simulatedStatus = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'edited'
      setMessage(`Synthetic review simulation saved as ${simulatedStatus}. No pharmacist credential was verified, and this action does not authorize dispensing.`)
      await loadPrescriptionQueue()
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prescription decision could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function savePrescriptionOrderEdit(order, event) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const items = order.items.flatMap((item) => {
      const quantity = Number(formData.get(`quantity_${item.medicine_id}`))
      return quantity > 0 ? [{ medicine_id: item.medicine_id, quantity }] : []
    })
    if (!items.length) {
      setError('Keep at least one matched medicine in the pharmacist review.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/api/orders/${order.id}/prescription-items`, {
        method: 'PUT',
        body: { items },
      })
      setEditingPrescriptionOrderId(null)
      await refresh()
      setMessage(`Prescription items for request #${order.id} were updated.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prescription items could not be updated.')
    } finally {
      setBusy(false)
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
          <span>{syntheticTestMode ? 'Review simulation' : 'Pharmacist review'}</span><strong>{pharmacistReviewOrders.length}</strong><small>Still awaiting review</small>
        </button>
        <button type="button" className={`storefront-order-metric ${orderFilter === 'aging' ? 'is-active' : ''}`} aria-pressed={orderFilter === 'aging'} onClick={() => setOrderFilter(orderFilter === 'aging' ? 'all' : 'aging')}>
          <span>Open 24+ hours</span><strong>{agingOrders.length}</strong><small>Based on request time</small>
        </button>
      </div>
      <p className="storefront-order-desk-summary">
        {needsActionOrders.length
          ? syntheticTestMode
            ? `${needsActionOrders.length} synthetic request${needsActionOrders.length === 1 ? ' needs' : 's need'} test follow-up. Review and completion actions are simulations only.`
            : `${needsActionOrders.length} request${needsActionOrders.length === 1 ? ' needs' : 's need'} store follow-up. ${pharmacistReviewOrders.length} ${pharmacistReviewOrders.length === 1 ? 'requires' : 'require'} responsible pharmacist review before confirmation.`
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
    <section className="storefront-prescription-queue" aria-labelledby="prescription-queue-title">
      <div className="storefront-admin-heading">
        <div><p className="storefront-eyebrow">SYNTHETIC PRESCRIPTION TEST · NOT CLINICAL REVIEW</p><h3 id="prescription-queue-title">Prescription review simulation</h3><p>{offlineDemo ? 'Synthetic review records only. No prescription image is uploaded, extracted, or clinically reviewed.' : 'Development and allowlisted staging only. Use synthetic records; uploaded test images are not clinically reviewed. Decisions below simulate workflow states and cannot authorize dispensing.'}</p></div>
        <button type="button" className="storefront-button secondary" onClick={() => void loadPrescriptionQueue()} disabled={busy}>Refresh queue</button>
      </div>
      {prescriptionFeatureState === 'checking' && <p role="status">Checking prescription review availability…</p>}
      {prescriptionFeatureState === 'disabled' && <div className="storefront-prescription-feature-status" role="status">
        <strong>Prescription review is turned off for this deployment.</strong>
        <p>This test-only workflow is disabled by default and must remain disabled in production. Enabling it in development or allowlisted synthetic staging does not provide pharmacist verification or authorize dispensing.</p>
      </div>}
      {prescriptionFeatureState === 'enabled' && !prescriptionQueue.length && <p>No prescriptions are waiting for review.</p>}
      {prescriptionQueue.map((item) => <article className="storefront-prescription-review-card" key={item.scan_id}>
        <div className="storefront-prescription-review-grid">
          <div className="storefront-prescription-review-photo">
            <strong>{offlineDemo ? 'Mock prescription record · No photo saved' : `Synthetic test image · Request #${item.order_id}`}</strong>
            {item.order_id && <button type="button" className="storefront-button secondary" onClick={() => void togglePrescriptionPhoto({ id: item.order_id })}>{prescriptionPhotos[item.order_id] ? 'Hide photo' : 'View photo beside extraction'}</button>}
            {item.order_id && prescriptionPhotos[item.order_id] && <img src={prescriptionPhotos[item.order_id].image_data} alt={`Prescription photo for request ${item.order_id}`} />}
          </div>
          <div className="storefront-prescription-extracted">
            <strong>Extracted medicines</strong>
            {item.extracted_medicines.length ? <table><thead><tr><th>Medicine</th><th>Strength</th><th>Qty</th><th>Confidence</th></tr></thead><tbody>{item.extracted_medicines.map((line, index) => <tr key={`${line.medicine || 'unknown'}-${index}`}><td>{line.medicine || 'Unclear'}</td><td>{line.strength || 'Unclear'}</td><td>{line.quantity ?? 'Unclear'}</td><td>{typeof line.confidence === 'number' ? `${Math.round(line.confidence * 100)}%` : 'No data'}</td></tr>)}</tbody></table> : <p>{offlineDemo ? 'No extraction fixture; no prescription image was uploaded or reviewed.' : 'No AI extraction. Review the original photo.'}</p>}
            <div className="storefront-prescription-flags">
              {item.stock_flags.map((flag, index) => <span key={`${flag.medicine}-${index}`} className={`storefront-feature-status ${flag.status === 'In stock' ? 'status-in-range' : ''}`}>{flag.status}: {flag.medicine}</span>)}
              {item.allergy_flags.map((flag, index) => <span key={`${flag.allergy}-${index}`} className="storefront-feature-status">Allergy review: {flag.allergy}</span>)}
              {item.interaction_flags.map((flag, index) => <span key={index} className="storefront-feature-status">Interaction: {flag.status}</span>)}
            </div>
          </div>
        </div>
        <div className="storefront-admin-actions">
          <button type="button" className="storefront-button" disabled={busy} onClick={() => void decidePrescriptionReview(item.scan_id, 'approve')}>Simulate approve</button>
          <button type="button" className="storefront-button secondary" disabled={busy} onClick={() => void decidePrescriptionReview(item.scan_id, 'edit')}>Simulate edit</button>
          <button type="button" className="storefront-button danger" disabled={busy} onClick={() => void decidePrescriptionReview(item.scan_id, 'reject')}>Simulate reject</button>
        </div>
      </article>)}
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
        {order.sourcing_medicine_name ? <div><strong>Sourcing request: {order.sourcing_quantity} × {order.sourcing_medicine_name}</strong><div className="storefront-admin-screenshot"><button type="button" className="storefront-button secondary" onClick={() => void toggleOrderScreenshot(order)}>{orderScreenshots[order.id] ? 'Hide screenshot' : 'View customer screenshot'}</button>{orderScreenshots[order.id] && <><a href={orderScreenshots[order.id]} download={`sourcing-request-${order.id}-screenshot`}>Download customer screenshot</a><img src={orderScreenshots[order.id]} alt={`Customer web-search screenshot for ${order.sourcing_medicine_name}`} /></>}</div></div> : order.prescription_scan_id ? <div className="storefront-prescription-review">
          <ul>{order.items.map((item) => <li key={item.medicine_id}>{item.quantity} × {item.name} · ₹{item.unit_price}{item.prescription_required ? ' · PRESCRIPTION REQUIRED' : ''}</li>)}</ul>
          <div className="storefront-prescription-owner-photo">
            <strong>Prescription · {order.prescription_review_status?.replaceAll('_', ' ')}</strong>
            {['submitted', 'in_review'].includes(order.prescription_review_status) && <button type="button" className="storefront-button secondary" onClick={() => void togglePrescriptionPhoto(order)}>{prescriptionPhotos[order.id] ? 'Hide prescription photo' : 'View prescription photo'}</button>}
            {prescriptionPhotos[order.id] && <><a href={prescriptionPhotos[order.id].image_data} download={`prescription-${order.id}.${prescriptionPhotos[order.id].media_type.split('/')[1] === 'jpeg' ? 'jpg' : prescriptionPhotos[order.id].media_type.split('/')[1]}`}>Download photo</a><img src={prescriptionPhotos[order.id].image_data} alt={`Customer prescription for order ${order.id}`} /></>}
            {['reviewed', 'rejected', 'expired', 'deleted'].includes(order.prescription_review_status) && <small>The original prescription image is no longer available.</small>}
            <button type="button" className="storefront-button secondary" onClick={() => void togglePrescriptionAudit(order)}>{prescriptionAudits[order.id] ? 'Hide audit log' : 'View audit log'}</button>
            {prescriptionAudits[order.id] && <ol className="storefront-prescription-audit">{prescriptionAudits[order.id].map((event, index) => <li key={`${event.event}-${event.created_at}-${index}`}><strong>{event.event.replaceAll('_', ' ')}</strong><span>{event.actor} · {new Date(event.created_at).toLocaleString('en-IN')}</span></li>)}</ol>}
          </div>
        </div> : <ul>{order.items.map((item) => <li key={item.medicine_id}>{item.quantity} × {item.name} · ₹{item.unit_price}{item.prescription_required ? ' · PRESCRIPTION REQUIRED' : ''}</li>)}</ul>}
        {order.requires_pharmacist_review && <p className="prescription-note">A responsible pharmacist must review prescription requirements and eligibility for sale before confirming this request.</p>}
        {order.prescription_scan_id && order.status === 'reviewing' && ['submitted', 'in_review'].includes(order.prescription_review_status) && <div>
          {editingPrescriptionOrderId === order.id
            ? <form className="storefront-admin-bill-form" onSubmit={(event) => void savePrescriptionOrderEdit(order, event)}>
              <h4>Edit matched medicines and quantities</h4>
              {order.items.map((item) => <label key={item.medicine_id}>{item.name} · requested quantity<input name={`quantity_${item.medicine_id}`} type="number" min="0" max="20" required defaultValue={item.quantity} /></label>)}
              <button className="storefront-button" disabled={busy}>{busy ? 'Saving…' : 'Save prescription edits'}</button>
              <button type="button" className="storefront-button secondary" onClick={() => setEditingPrescriptionOrderId(null)}>Cancel edit</button>
            </form>
            : <button type="button" className="storefront-button secondary" onClick={() => setEditingPrescriptionOrderId(order.id)}>Edit matched items</button>}
        </div>}
        {order.bill && <div className="storefront-admin-bill"><strong>Bill total: ₹{order.bill.total}</strong><span>Payment instructions: {order.bill.payment_details}</span></div>}
        <div className="storefront-admin-actions">
          {order.status === 'requested' && <button className="storefront-button secondary" disabled={busy} onClick={() => void updateOrder(order, 'reviewing')}>Start review</button>}
          {['requested', 'reviewing', 'confirmed'].includes(order.status) && <button className="storefront-button danger" disabled={busy} onClick={() => void updateOrder(order, 'declined')}>Decline</button>}
          {order.status === 'confirmed' && <button className="storefront-button secondary" disabled={busy} onClick={() => void updateOrder(order, 'completed')}>{syntheticTestMode ? 'Simulate completion' : 'Mark completed'}</button>}
        </div>
        {order.status === 'reviewing' && <form className="storefront-admin-bill-form" onSubmit={(event) => { event.preventDefault(); void updateOrder(order, 'confirmed', new FormData(event.currentTarget)) }}>
          <h4>{syntheticTestMode ? 'Simulate request acceptance and test bill' : 'Accept request and issue electronic bill'}</h4>
          {(order.sourcing_medicine_name ? [{ name: order.sourcing_medicine_name, quantity: order.sourcing_quantity }] : order.items).map((item, index) => <label key={`${item.name}-${index}`}>{item.quantity} × {item.name} · final unit price<input name={`unit_price_${index}`} type="number" min="0.01" step="0.01" required defaultValue={order.sourcing_medicine_name ? '' : item.unit_price} /></label>)}
          <label>Delivery fee<input name="delivery_fee" type="number" min="0" step="0.01" defaultValue="0" required /></label>
          <label>Tax amount<input name="tax_amount" type="number" min="0" step="0.01" defaultValue="0" required /></label>
          <label>Payment details/instructions<textarea name="payment_details" required minLength="3" maxLength="1000" placeholder="Payment method and instructions for the customer" /></label>
          {order.requires_pharmacist_review && <label className="storefront-consent"><input name="pharmacist_review_completed" type="checkbox" required /><span>{syntheticTestMode ? 'Simulate pharmacist review for this synthetic test only. This does not verify credentials or authorize dispensing.' : 'I am the responsible pharmacist and have reviewed prescription requirements and eligibility for sale.'}</span></label>}
          <button className="storefront-button" disabled={busy}>{busy ? 'Issuing…' : syntheticTestMode ? 'Simulate acceptance & test bill' : 'Accept request & issue bill'}</button>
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
