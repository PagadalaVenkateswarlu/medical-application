import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { getIdentityPlatformErrorMessage, identityPlatformAuth, isIdentityPlatformConfigured } from './lib/identityPlatform'
import { apiRequest } from './lib/api'
import { getAuthContinueUrl } from './lib/authContinueUrl'
import { clearDevAuthSession, devAuthEnabled, getDevAuthUser, isDevAuthUser, startDevAuthSession } from './lib/devAuth'
import { isLocalDemoBuild, isLocalDemoMode } from './lib/localDemoMode'
import { paletteOptions } from './lib/themePalettes'
import MedicineLabelInformation from './MedicineLabelInformation'
import MedicineProductImage from './MedicineProductImage'
import PageGuideDialog from './PageGuide'
import { StoreFeatureAvailability } from './FeatureAvailability'
import PlatformAdmin from './PlatformAdmin'
import PhoneVerification, { PhoneOtpSignIn } from './PhoneVerification'
import { StorefrontAdmin, StorefrontChatInbox, StorefrontProfile } from './Storefront'
import {
  applyActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  getIdTokenResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as identityPlatformSignOut,
  updateProfile,
  verifyPasswordResetCode,
} from '@firebase/auth'
import './App.css'

const supplierSites = [
  { match: /cipla/i, name: 'Cipla', domain: 'cipla.com', url: 'https://www.cipla.com/' },
  { match: /sun pharma|sun pharmaceutical/i, name: 'Sun Pharma', domain: 'sunpharma.com', url: 'https://sunpharma.com/' },
  { match: /abbott/i, name: 'Abbott', domain: 'abbott.com', url: 'https://www.abbott.com/' },
  { match: /\busv\b/i, name: 'USV', domain: 'usv.in', url: 'https://www.usv.in/' },
  { match: /dr\.?\s*reddy/i, name: 'Dr. Reddy’s Laboratories', domain: 'drreddys.com', url: 'https://www.drreddys.com/' },
]

function getSupplierSite(company) {
  return supplierSites.find((supplier) => supplier.match.test(company || ''))
}

function supplierSearchUrl(supplier, medicine) {
  const search = `site:${supplier.domain} ${medicine} ${supplier.name} product`
  return `https://www.google.com/search?q=${encodeURIComponent(search)}`
}

const navGroups = [
  { label: 'WORKSPACE', items: [['Overview', 'grid'], ['Inventory', 'box'], ['Out of stock', 'alert'], ['Sales', 'trend'], ['Bills', 'receipt'], ['Purchases', 'cart'], ['Calendar', 'calendar']] },
  { label: 'MANAGE', items: [['Online orders', 'globe'], ['Profile', 'store'], ['Customer chat', 'chat'], ['Notifications', 'inbox'], ['Customer history', 'users'], ['Team access', 'users'], ['New medicines', 'bookmark'], ['Reports', 'chart']] },
  { label: 'INTELLIGENCE', items: [['AI insights', 'spark'], ['Feature status', 'spark'], ['Connections', 'link']] },
]

const staffNavigation = new Set(['Overview', 'Inventory', 'Out of stock', 'Sales'])
const staffSectionPermission = {
  Overview: 'inventory',
  Inventory: 'inventory',
  'Out of stock': 'inventory',
  Sales: 'sales',
}
const staffPermissionChoices = [
  { key: 'inventory', label: 'Inventory access', description: 'Overview, Inventory, and Out of stock' },
  { key: 'sales', label: 'Sales entry', description: 'Current non-prescription sales' },
]
const defaultStaffPermissions = staffPermissionChoices.map(({ key }) => key)
const refreshIntervalMs = 5 * 60 * 1000

function FilterSelect({ label, value, options, onChange, className = '', suggestion = null }) {
  const id = useId()
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const optionRefs = useRef([])
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value))
  const [activeIndex, setActiveIndex] = useState(selectedIndex)
  const [open, setOpen] = useState(false)
  const [popoverStyle, setPopoverStyle] = useState(null)
  const selectedOption = options[selectedIndex]

  const updatePopoverPlacement = useCallback(() => {
    const bounds = rootRef.current?.getBoundingClientRect()
    if (!bounds) return
    const width = Math.min(320, window.innerWidth - 28)
    const left = Math.max(14, Math.min(bounds.right - width, window.innerWidth - width - 14))
    const availableHeight = window.innerHeight - bounds.bottom - 16
    setPopoverStyle({
      left: `${left - bounds.left}px`,
      right: 'auto',
      width: `${width}px`,
      maxHeight: `${Math.max(80, Math.min(380, availableHeight))}px`,
    })
  }, [])

  useEffect(() => {
    if (!open) return undefined
    window.addEventListener('resize', updatePopoverPlacement)
    return () => window.removeEventListener('resize', updatePopoverPlacement)
  }, [open, updatePopoverPlacement])

  useEffect(() => {
    if (!open) return undefined
    function dismissOutside(event) {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false)
        setPopoverStyle(null)
      }
    }
    function dismissOnEscape(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        setPopoverStyle(null)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnEscape)
    }
  }, [open])

  useEffect(() => {
    if (open) optionRefs.current[activeIndex]?.focus()
  }, [activeIndex, open])

  function toggleMenu() {
    if (!open) {
      setActiveIndex(selectedIndex)
      updatePopoverPlacement()
    } else {
      setPopoverStyle(null)
    }
    setOpen((current) => !current)
  }

  function moveActiveOption(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((current) => (current + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActiveIndex(event.key === 'Home' ? 0 : options.length - 1)
    }
  }

  function selectOption(option) {
    onChange(option.value)
    setOpen(false)
    setPopoverStyle(null)
    triggerRef.current?.focus()
  }

  return <div className={`filter-select ${className}`} ref={rootRef}>
    <button
      ref={triggerRef}
      type="button"
      className="filter-select-trigger"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={`${id}-options`}
      onClick={toggleMenu}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          setActiveIndex(selectedIndex)
          updatePopoverPlacement()
          setOpen(true)
        }
      }}
    >
      <span>{selectedOption?.label || value}</span>
      <span className="filter-select-chevron" aria-hidden="true">⌄</span>
    </button>
    {open && <div className="filter-select-popover" style={popoverStyle}>
      {suggestion && <div className="filter-select-smart">
        <span>Smart suggestion · based on this page</span>
        <button type="button" onClick={() => selectOption(suggestion)}>
          <strong>{suggestion.label}</strong>
          {suggestion.description && <small>{suggestion.description}</small>}
        </button>
        <small>Uses visible records only; no data is sent to an AI service.</small>
      </div>}
      <div className="filter-select-options" id={`${id}-options`} role="listbox" aria-label={`${label} options`}>
        {options.map((option, index) => <button
          key={option.value}
          ref={(element) => { optionRefs.current[index] = element }}
          type="button"
          className="filter-select-option"
          role="option"
          aria-selected={option.value === value}
          tabIndex={activeIndex === index ? 0 : -1}
          onClick={() => selectOption(option)}
          onKeyDown={moveActiveOption}
        >
          <strong>{option.label}</strong>
          {option.description && <small>{option.description}</small>}
        </button>)}
      </div>
    </div>}
  </div>
}

function staffCanAccessPage(page, permissions) {
  return staffNavigation.has(page) && permissions.includes(staffSectionPermission[page])
}

function firstStaffPage(permissions) {
  return staffCanAccessPage('Overview', permissions) ? 'Overview' : 'Sales'
}
const customerPrivacyNoticeVersion = '2026-12-05-v2'

function getAuthErrorMessage(error) {
  return getIdentityPlatformErrorMessage(error)
}

const tourSteps = [
  { page: 'Overview', icon: 'grid', description: 'A quick summary of stock, sales, low-stock medicines, and recent activity.' },
  { page: 'Inventory', icon: 'box', description: 'Keep medicine names, brands, manufacturers, categories, prices, and quantities together.' },
  { page: 'Out of stock', icon: 'alert', description: 'See medicines with zero units separately so restocking needs are easy to spot.' },
  { page: 'Sales', icon: 'trend', description: 'Save the medicine, quantity, price, and optional customer details for each sale.' },
  { page: 'Bills', icon: 'receipt', description: 'Review saved sales and purchases, and print customer-ready sales receipts.' },
  { page: 'Purchases', icon: 'cart', description: 'Store supplier, medicine, quantity, unit cost, and purchase totals.' },
  { page: 'Online orders', icon: 'globe', description: 'Manage storefront requests; prescription review and completion are test simulations only and cannot authorize dispensing.' },
  { page: 'Profile', icon: 'store', description: 'Manage the public store details, customer contact information, and nearby-search location.' },
  { page: 'Calendar', icon: 'calendar', description: 'Browse recorded sales, purchases, and orders received from connected providers.' },
  { page: 'Notifications', icon: 'inbox', description: 'Review saved stock alerts and sale, purchase, and order activity in one place.' },
  { page: 'Customer history', icon: 'users', description: 'Search consented customer records and view previous sale items as an owner-only reference.' },
  { page: 'New medicines', icon: 'bookmark', description: 'Save medicines you may want to add, check, or discuss with suppliers later.' },
  { page: 'Reports', icon: 'chart', description: 'Compare sales, purchases, and stock summaries across reporting periods.' },
  { page: 'AI insights', icon: 'spark', description: 'Review explainable operational observations based on medicine sales and stock levels. These are not medical advice.' },
  { page: 'Feature status', icon: 'spark', description: 'Check which pharmacy modules are enabled, what is only a scaffold, and which provider or safety reviews remain.' },
  { page: 'Connections', icon: 'link', description: 'See supplier suggestions based on medicine companies and open public supplier searches. Availability is not verified.' },
]

const money = (value) => `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

function Icon({ name, size = 18 }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    box: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 8 9 5 9-5M3 8v9l9 5 9-5V8M12 13v9" /></>,
    alert: <><path d="M10.3 4.3 2.5 18a2 2 0 0 0 1.8 3h15.4a2 2 0 0 0 1.8-3L13.7 4.3a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4m0 4h.01" /></>,
    trend: <><path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
    cart: <><circle cx="9" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M2 3h2l2.7 12.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6L22 8H5" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>,
    store: <><path d="M3 10h18v10H3z" /><path d="M2 10 4 4h16l2 6M8 20v-6h8v6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" /></>,
    inbox: <><path d="M4 4h16v16H4z" /><path d="M4 13h4l2 3h4l2-3h4" /><path d="M9 9h6" /></>,
    chat: <><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /></>,
    compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>,
    bookmark: <><path d="M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18l-6-4-6 4V4Z" /></>,
    chart: <><path d="M3 3v18h18" /><path d="m19 9-5 5-4-4-5 5" /></>,
    receipt: <><path d="M4 3h16v18l-3-2-3 2-2-2-3 2-2-2-3 2V3Z" /><path d="M8 8h8M8 12h8M8 16h4" /></>,
    print: <><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v7H6zM18 12h.01" /></>,
    spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1 2.5 2.5 1-2.5 1L19 21l-1-2.5-2.5-1 2.5-1L19 14Z" /></>,
    link: <><path d="M10 13a5 5 0 0 0 7.1 0l3-3A5 5 0 0 0 13 2.9l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.1 0l-3 3A5 5 0 0 0 11 21.1l1.7-1.7" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>,
    moon: <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    arrow: <><path d="M5 12h14m-7-7 7 7-7 7" /></>,
    arrowLeft: <><path d="M19 12H5m7 7-7-7 7-7" /></>,
    pill: <><path d="m10.5 20.5 10-10a5.7 5.7 0 0 0-8-8l-10 10a5.7 5.7 0 0 0 8 8Z" /><path d="m8.5 8.5 7 7" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5m5 5H9" /></>,
    filter: <><path d="M4 7h16M7 12h10m-7 5h4" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></>,
    palette: <><path d="M12 3a9 9 0 1 0 0 18h1.2a2 2 0 0 0 1.4-3.4 1.9 1.9 0 0 1 1.4-3.2H18a3 3 0 0 0 3-3c0-4.6-4-8.4-9-8.4Z" /><path d="M7.5 10h.01M10 7.5h.01M14 7.5h.01" /></>,
    refresh: <><path d="M20 11a8 8 0 0 0-14.9-3L3 11" /><path d="M3 4v7h7M4 13a8 8 0 0 0 14.9 3L21 13" /><path d="M21 20v-7h-7" /></>,
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name] || paths.pill}</svg>
}

function Brand({ compact = false }) {
  return <div className={`brand ${compact ? 'brand-compact' : ''}`}>
    <div className="brand-mark"><span>V</span><i>+</i></div>
    {!compact && <div className="brand-copy"><strong>VENKATESWARA</strong><span>MEDICAL STORE</span></div>}
  </div>
}

function TeamAccess() {
  const [invitations, setInvitations] = useState([])
  const [email, setEmail] = useState('')
  const [defaultPermissions, setDefaultPermissions] = useState(defaultStaffPermissions)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const invitationsRefreshInFlight = useRef(false)
  const invitationsLastRefreshAt = useRef(0)
  const invitationsActive = useRef(false)

  async function refreshInvitations() {
    const result = await apiRequest('/api/team/invitations')
    setInvitations(result)
  }

  useEffect(() => {
    invitationsActive.current = true

    async function loadInvitations(force = false) {
      if (!invitationsActive.current || invitationsRefreshInFlight.current || (!force && Date.now() - invitationsLastRefreshAt.current < 10_000)) return
      invitationsRefreshInFlight.current = true
      invitationsLastRefreshAt.current = Date.now()
      try {
        const result = await apiRequest('/api/team/invitations')
        if (invitationsActive.current) {
          setInvitations(result)
          setError('')
        }
      } catch (requestError) {
        if (invitationsActive.current) setError(requestError.message)
      } finally {
        invitationsRefreshInFlight.current = false
      }
    }

    const refreshWhenActive = () => {
      if (document.visibilityState === 'visible') void loadInvitations()
    }
    const timer = window.setInterval(refreshWhenActive, refreshIntervalMs)
    window.addEventListener('focus', refreshWhenActive)
    document.addEventListener('visibilitychange', refreshWhenActive)
    void loadInvitations(true)
    return () => {
      invitationsActive.current = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshWhenActive)
      document.removeEventListener('visibilitychange', refreshWhenActive)
    }
  }, [])

  async function invite(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest('/api/team/invitations', {
        method: 'POST',
        body: { email, permissions: defaultPermissions },
      })
      setEmail('')
      setMessage(isLocalDemoMode()
        ? 'Mock invitation recorded locally. No email was sent; use the mock sales-staff role to test permissions.'
        : 'Invitation sent. It expires in 24 hours.')
      await refreshInvitations()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  function toggleInvitationPermission(invitationId, permission) {
    setInvitations((current) => current.map((invitation) => {
      if (invitation.id !== invitationId) return invitation
      const permissions = invitation.permissions || []
      return {
        ...invitation,
        permissions: permissions.includes(permission)
          ? permissions.filter((value) => value !== permission)
          : [...permissions, permission],
      }
    }))
  }

  async function savePermissions(event, invitation) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await apiRequest(`/api/team/invitations/${invitation.id}/permissions`, {
        method: 'PUT',
        body: { permissions: invitation.permissions || [] },
      })
      setInvitations((current) => current.map((item) => item.id === invitation.id
        ? { ...item, permissions: result.permissions }
        : item))
      setMessage(`Access saved for ${invitation.email}.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function revoke(invitation) {
    if (!window.confirm(`Remove staff access for ${invitation.email}?`)) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (invitation.accepted_by) {
        await apiRequest(`/api/team/staff/${encodeURIComponent(invitation.accepted_by)}`, { method: 'DELETE' })
      } else {
        await apiRequest(`/api/team/invitations/${invitation.id}`, { method: 'DELETE' })
      }
      setMessage('Staff access or invitation revoked.')
      await refreshInvitations()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageHeading eyebrow="STORE OWNER CONTROLS" title="Team access." description="Invite staff and review access to this store." />
    <section className="panel privacy-settings-panel">
      <div className="panel-heading"><div><span className="panel-kicker">OWNER-CONTROLLED ACCESS</span><h2>Choose staff sections</h2></div></div>
      <p>Grant only the sections each person needs. Inventory access includes Overview, Inventory, and Out of stock. Sales entry allows current non-prescription sales and returns only eligible in-stock items. Bills, purchases, customer history, reports, privacy tools, and team management remain owner-only regardless of these selections.</p>
      {error && <p className="auth-alert auth-alert-error" role="alert">{error}</p>}
      {message && <p className="auth-alert" role="status">{message}</p>}
      <form className="team-invite-form" onSubmit={invite}>
        <label>Staff email<input type="email" required maxLength="254" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="staff@example.com" /></label>
        <fieldset className="team-permission-fieldset">
          <legend>Default access for this invitation</legend>
          <div className="team-permission-options">{staffPermissionChoices.map((choice) => <label className="team-permission-option" key={choice.key}>
            <input type="checkbox" checked={defaultPermissions.includes(choice.key)} onChange={() => setDefaultPermissions((current) => current.includes(choice.key) ? current.filter((value) => value !== choice.key) : [...current, choice.key])} />
            <span><strong>{choice.label}</strong><small>{choice.description}</small></span>
          </label>)}</div>
        </fieldset>
        <button className="primary-button" type="submit" disabled={busy || !email.trim()}><Icon name="plus" size={15} /> {busy ? 'Please wait…' : 'Send staff invitation'}</button>
      </form>
      <p className="detail-note">Invitations expire after 24 hours and require verification of the invited email. Access changes are checked by the API, not just hidden in the menu.</p>
    </section>
    <section className="panel privacy-history-panel">
      <div className="panel-heading"><div><span className="panel-kicker">CURRENT AND RECENT ACCESS</span><h2>Staff invitations</h2></div><span className="channel-tag">{invitations.length}</span></div>
      {invitations.length ? <div className="privacy-audit-list">{invitations.map((invitation) => <div className="team-access-item" key={invitation.id}>
        <div className="privacy-audit-row team-access-row"><strong>{invitation.email}</strong><span>{invitation.status === 'accepted' ? 'Staff access active' : `Invitation ${invitation.status}`}</span><time>{invitation.status === 'pending' ? `Expires ${new Date(invitation.expires_at).toLocaleString('en-IN')}` : new Date(invitation.created_at).toLocaleDateString('en-IN')}</time>{['pending', 'accepted'].includes(invitation.status) && <button className="text-button" type="button" disabled={busy} onClick={() => void revoke(invitation)}>{invitation.status === 'accepted' ? 'Remove access' : 'Revoke invitation'}</button>}</div>
        {['pending', 'accepted'].includes(invitation.status) && <form className="team-staff-permission-form" onSubmit={(event) => void savePermissions(event, invitation)}>
          <fieldset className="team-permission-fieldset">
            <legend>Allowed sections</legend>
            <div className="team-permission-options">{staffPermissionChoices.map((choice) => <label className="team-permission-option" key={choice.key}>
              <input type="checkbox" checked={(invitation.permissions || []).includes(choice.key)} onChange={() => toggleInvitationPermission(invitation.id, choice.key)} />
              <span><strong>{choice.label}</strong><small>{choice.description}</small></span>
            </label>)}</div>
          </fieldset>
          <button className="secondary-button" type="submit" disabled={busy}>Save access</button>
        </form>}
      </div>)}</div> : <div className="calendar-empty"><strong>No staff invitations</strong><p>Invite a team member when you are ready.</p></div>}
    </section>
  </>
}

function App() {
  const notificationsRef = useRef([])
  const notificationWriteQueue = useRef(Promise.resolve())
  const workspaceRefreshRef = useRef(null)
  const allowUnverifiedSession = useRef(false)
  const verificationPendingRef = useRef(false)
  const authActionInProgress = useRef(false)
  const [signedIn, setSignedIn] = useState(false)
  const [syntheticEnvironmentState, setSyntheticEnvironmentState] = useState('unknown')
  const [authRole, setAuthRole] = useState('owner')
  const [staffPermissions, setStaffPermissions] = useState([])
  const [authUser, setAuthUser] = useState(null)
  const [phoneVerificationOpen, setPhoneVerificationOpen] = useState(false)
  const [phoneOtpOpen, setPhoneOtpOpen] = useState(false)
  const [authReady, setAuthReady] = useState(() => !identityPlatformAuth)
  const [authMode, setAuthMode] = useState('sign-in')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [accountAlreadyExists, setAccountAlreadyExists] = useState(false)
  const [authMessage, setAuthMessage] = useState('')
  const [authEmail, setAuthEmail] = useState('')
  const [staffInviteToken, setStaffInviteToken] = useState(() => {
    const urlToken = new URL(window.location.href).searchParams.get('staffInvite')
    if (urlToken) sessionStorage.setItem('vm-staff-invite', urlToken)
    return urlToken || sessionStorage.getItem('vm-staff-invite') || ''
  })
  const [verificationPending, setVerificationPending] = useState(false)
  const [passwordResetCode, setPasswordResetCode] = useState('')
  const [workspaceLoading, setWorkspaceLoading] = useState(false)
  const [workspaceError, setWorkspaceError] = useState('')
  const [storeName, setStoreName] = useState('')
  const [theme, setTheme] = useState(() => localStorage.getItem('vm-theme') || 'light')
  const [palette, setPalette] = useState(() => localStorage.getItem('vm-palette') || 'sage')
  const [active, setActive] = useState('Overview')
  const [medicines, setMedicines] = useState([])
  const [query, setQuery] = useState('')
  const [inventorySearchQuery, setInventorySearchQuery] = useState('')
  const [category, setCategory] = useState('All categories')
  const [sort, setSort] = useState('sales')
  const [modal, setModal] = useState(false)
  const [labelInfoMedicine, setLabelInfoMedicine] = useState(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [notificationOpen, setNotificationOpen] = useState(false)
  const profileRef = useRef(null)
  const paletteRef = useRef(null)
  const notificationRef = useRef(null)
  const [tourOpen, setTourOpen] = useState(false)
  const [tourStep, setTourStep] = useState(0)
  const [detailView, setDetailView] = useState(null)
  const [transactionModal, setTransactionModal] = useState(null)
  const [selectedSupplier, setSelectedSupplier] = useState('')
  const [calendarOffset, setCalendarOffset] = useState(0)
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({ name: '', brand: '', company: '', category: 'Pain relief', stock: '', price: '', publicListed: false, prescriptionRequired: false })
  const [savedNotes, setSavedNotes] = useState([])

  useEffect(() => {
    if (!signedIn) return undefined
    let active = true
    void apiRequest('/api/features')
      .then((settings) => {
        if (typeof settings.synthetic_test_mode !== 'boolean') {
          throw new Error('Synthetic environment status is missing.')
        }
        if (active) setSyntheticEnvironmentState(settings.synthetic_test_mode ? 'synthetic' : 'production')
      })
      .catch(() => {
        if (active) setSyntheticEnvironmentState('unavailable')
      })
    return () => { active = false }
  }, [signedIn])
  const [purchases, setPurchases] = useState([])
  const [sales, setSales] = useState([])
  const [printRecord, setPrintRecord] = useState(null)
  const [onlineOrders, setOnlineOrders] = useState([])
  const [notifications, setNotifications] = useState([])
  const [privacySettings, setPrivacySettings] = useState({ customer_retention_months: 24, transaction_retention_months: '', privacy_contact_email: '' })
  const [auditEvents, setAuditEvents] = useState([])
  const [privacyRequests, setPrivacyRequests] = useState([])
  const [pageGuideOpen, setPageGuideOpen] = useState(false)

  useEffect(() => {
    if (!profileOpen && !paletteOpen && !notificationOpen) return undefined

    function dismissOutside(event) {
      if (!profileRef.current?.contains(event.target)) setProfileOpen(false)
      if (!paletteRef.current?.contains(event.target)) setPaletteOpen(false)
      if (!notificationRef.current?.contains(event.target)) setNotificationOpen(false)
    }

    function dismissOnEscape(event) {
      if (event.key === 'Escape') {
        setProfileOpen(false)
        setPaletteOpen(false)
        setNotificationOpen(false)
      }
    }

    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnEscape)
    }
  }, [profileOpen, paletteOpen, notificationOpen])

  useEffect(() => {
    if (!staffInviteToken) return
    const url = new URL(window.location.href)
    url.searchParams.delete('staffInvite')
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`)
    setAuthMode('sign-in')
    setAuthMessage('You have a staff invitation. Sign in or create an account using the invited email address to accept it.')
  }, [])

  useEffect(() => {
    let active = true
    let authActionPending = Boolean(new URL(window.location.href).searchParams.get('oobCode'))
    const resolveUser = async (user) => {
      if (!active) return
      const devUser = getDevAuthUser()
      if (devUser) {
        if (devUser.devRole === 'customer') {
          window.location.replace('/shop')
          return
        }
        const isPlatformAdmin = devUser.devRole === 'platform_admin'
        setAuthUser(devUser)
        setAuthRole(isPlatformAdmin ? 'platform_admin' : devUser.devRole === 'staff' ? 'staff' : 'owner')
        setStaffPermissions([])
        setActive(isPlatformAdmin ? 'Recall registry' : 'Overview')
        setStoreName(isPlatformAdmin ? 'Platform administration' : '')
        setSignedIn(true)
        setWorkspaceLoading(!isPlatformAdmin)
        if (isPlatformAdmin) {
          workspaceRefreshRef.current = null
          setMedicines([])
          setSales([])
          setPurchases([])
          setSavedNotes([])
          setNotifications([])
          notificationsRef.current = []
          setOnlineOrders([])
          setAuditEvents([])
          setPrivacyRequests([])
          setPrivacySettings({ customer_retention_months: 24, transaction_retention_months: '', privacy_contact_email: '' })
        }
        setWorkspaceError('')
        setAuthError('')
        setAuthReady(true)
        return
      }
      if (!user) {
        setAuthUser(null)
        setAuthRole('owner')
        setStaffPermissions([])
        setActive('Overview')
        setSignedIn(false)
        setStoreName('')
        setMedicines([])
        setSales([])
        setPurchases([])
        setSavedNotes([])
        setNotifications([])
        notificationsRef.current = []
        setOnlineOrders([])
        setAuditEvents([])
        setPrivacyRequests([])
        setPrivacySettings({ customer_retention_months: 24, transaction_retention_months: '', privacy_contact_email: '' })
        setPrivacySettings({ customer_retention_months: 24, transaction_retention_months: '', privacy_contact_email: '' })
        if (!authActionPending) setAuthReady(true)
        return
      }

      if (!user.emailVerified) {
        setAuthUser(null)
        setSignedIn(false)
        setAuthMessage('Verify your email address using the link we sent before signing in.')
        if (!allowUnverifiedSession.current && !verificationPendingRef.current) void identityPlatformSignOut(identityPlatformAuth).catch(() => {})
        if (!authActionPending) setAuthReady(true)
        return
      }

      verificationPendingRef.current = false
      setVerificationPending(false)
      setAuthUser(user)
      const tokenResult = await getIdTokenResult(user)
      if (tokenResult.claims.platform_admin === true) {
        setAuthRole('platform_admin')
        setStaffPermissions([])
        setActive('Recall registry')
        setStoreName('Platform administration')
        setSignedIn(true)
        setWorkspaceLoading(false)
        workspaceRefreshRef.current = null
        setMedicines([])
        setSales([])
        setPurchases([])
        setSavedNotes([])
        setNotifications([])
        notificationsRef.current = []
        setOnlineOrders([])
        setAuditEvents([])
        setPrivacyRequests([])
        setWorkspaceError('')
        setAuthError('')
        if (!authActionPending) setAuthReady(true)
        return
      }
      if (tokenResult.claims.store_role === 'customer') {
        window.location.replace('/shop')
        return
      }
      const role = tokenResult.claims.store_role === 'staff' ? 'staff' : 'owner'
      setAuthRole(role)
      setStaffPermissions([])
      setActive('Overview')

      setSignedIn(true)
      setWorkspaceLoading(true)
      setWorkspaceError('')
      setAuthError('')
      if (!authActionPending) setAuthReady(true)
    }

    const unsubscribe = identityPlatformAuth
      ? onAuthStateChanged(identityPlatformAuth, (user) => {
        void resolveUser(user).catch((error) => {
          if (!active) return
          setAuthError(`Could not verify your sign-in session: ${error.message}`)
          setSignedIn(false)
          if (!authActionPending) setAuthReady(true)
        })
      })
      : () => {}

    async function handleAuthAction() {
      const url = new URL(window.location.href)
      const mode = url.searchParams.get('mode')
      const code = url.searchParams.get('oobCode')
      if (!mode || !code) return
      try {
        if (mode === 'verifyEmail') {
          await applyActionCode(identityPlatformAuth, code)
          await identityPlatformSignOut(identityPlatformAuth)
          setAuthMode('sign-in')
          setAuthMessage('Email verified. You can now sign in with your email and password.')
        } else if (mode === 'resetPassword') {
          await verifyPasswordResetCode(identityPlatformAuth, code)
          await identityPlatformSignOut(identityPlatformAuth)
          setPasswordResetCode(code)
          setAuthMode('update-password')
          setAuthMessage('Choose a new password for your account.')
        }
      } catch {
        setAuthError('This email action link is invalid or has expired. Request a new link and try again.')
        setAuthMode('sign-in')
      } finally {
        url.search = ''
        url.hash = ''
        window.history.replaceState({}, document.title, url.pathname)
      }
    }
    if (identityPlatformAuth) {
      void handleAuthAction().finally(() => {
        authActionPending = false
        if (active) setAuthReady(true)
      })
    } else {
      void resolveUser(null).finally(() => {
        if (active) setAuthReady(true)
      })
    }

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!signedIn || !authUser || authRole === 'platform_admin') return undefined
    let active = true
    let refreshing = false
    let lastRefreshAt = 0

    async function loadWorkspace(force = false) {
      if (!active || refreshing || (!force && Date.now() - lastRefreshAt < 10_000)) return
      refreshing = true
      lastRefreshAt = Date.now()
      try {
        const workspace = await apiRequest('/api/workspace')
        const privacy = authRole === 'owner' ? await apiRequest('/api/privacy') : null
        if (!active) return
        setWorkspaceError('')
        const collections = workspace.data || {}
        setStoreName(workspace.store?.store_name || '')
        setStaffPermissions(authRole === 'staff' ? workspace.staff_permissions || [] : [])
        setMedicines(collections.medicines || [])
        setSales(collections.sales || [])
        setPurchases(collections.purchases || [])
        setSavedNotes(collections.notes || [])
        setNotifications(collections.notifications || [])
        notificationsRef.current = collections.notifications || []
        setOnlineOrders(collections.online_orders || [])
        if (privacy) {
          setPrivacySettings({
            customer_retention_months: privacy.settings.customer_retention_months,
            transaction_retention_months: privacy.settings.transaction_retention_months ?? '',
            privacy_contact_email: privacy.settings.privacy_contact_email || '',
          })
          setAuditEvents(privacy.audit || [])
          setPrivacyRequests(privacy.requests || [])
        } else {
          setPrivacySettings({ customer_retention_months: 24, transaction_retention_months: '', privacy_contact_email: '' })
          setAuditEvents([])
          setPrivacyRequests([])
        }
      } catch (error) {
        if (!active) return
        setStaffPermissions([])
        setWorkspaceError(`Could not load your store data. ${error instanceof Error ? error.message : 'Unexpected error'}`)
      } finally {
        refreshing = false
        if (active) setWorkspaceLoading(false)
      }
    }

    workspaceRefreshRef.current = () => loadWorkspace(true)
    const refreshWhenActive = () => {
      if (document.visibilityState === 'visible') void loadWorkspace()
    }
    const timer = window.setInterval(refreshWhenActive, refreshIntervalMs)
    window.addEventListener('focus', refreshWhenActive)
    document.addEventListener('visibilitychange', refreshWhenActive)
    void loadWorkspace(true)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshWhenActive)
      document.removeEventListener('visibilitychange', refreshWhenActive)
      workspaceRefreshRef.current = null
    }
  }, [signedIn, authUser, authRole])

  useEffect(() => {
    if (authRole !== 'staff' || staffPermissions.length === 0) return
    if (!staffCanAccessPage(active, staffPermissions)) setActive(firstStaffPage(staffPermissions))
  }, [authRole, active, staffPermissions])

  useEffect(() => {
    if (!detailView) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setDetailView(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [detailView])

  useEffect(() => {
    if (!printRecord) return undefined
    const handleAfterPrint = () => setPrintRecord(null)
    const printTimeout = window.setTimeout(() => window.print(), 150)
    window.addEventListener('afterprint', handleAfterPrint)
    return () => {
      window.clearTimeout(printTimeout)
      window.removeEventListener('afterprint', handleAfterPrint)
    }
  }, [printRecord])

  const stockCount = medicines.reduce((sum, item) => sum + item.stock, 0)
  const outOfStock = medicines.filter((item) => item.stock === 0)
  const lowStock = medicines.filter((item) => item.stock > 0 && item.stock <= 20)
  const unreadNotifications = notifications.filter((item) => !item.read).length
  const availableTourSteps = authRole === 'owner'
    ? tourSteps
    : tourSteps.filter((step) => staffCanAccessPage(step.page, staffPermissions)).map((step) => (
      step.page === 'Sales'
        ? { ...step, description: 'Record a current sale from in-stock, non-prescription medicines. Past bills and customer details are restricted to the store owner.' }
        : step
    ))
  const filteredMedicines = useMemo(() => medicines
    .filter((item) => active !== 'Out of stock' || item.stock === 0)
    .filter((item) => category === 'All categories' || item.category === category)
    .filter((item) => `${item.name} ${item.generic} ${item.brand} ${item.company}`.toLowerCase().includes(inventorySearchQuery.toLowerCase()))
    .sort((a, b) => sort === 'sales' && authRole === 'owner' ? b.sales - a.sales : sort === 'stock' ? a.stock - b.stock : a.name.localeCompare(b.name)), [medicines, active, category, inventorySearchQuery, sort, authRole])

  async function saveCollection(collection, payload) {
    if (!authUser) {
      setNotice('Your session expired. Sign in again before saving changes.')
      return false
    }
    try {
      await apiRequest(`/api/workspace/${collection}`, { method: 'PUT', body: { payload } })
      return true
    } catch (error) {
      setNotice(`Could not save your changes: ${error instanceof Error ? error.message : 'Network error'}`)
      return false
    }
  }

  async function addNotification(notification) {
    const write = notificationWriteQueue.current.then(async () => {
      const next = [{ id: Date.now(), time: new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }), read: false, ...notification }, ...notificationsRef.current].slice(0, 60)
      const saved = await saveCollection('notifications', next)
      if (saved) {
        notificationsRef.current = next
        setNotifications(next)
      }
      return saved
    })
    const result = write.catch((error) => {
      setNotice(`Could not save your notification: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return false
    })
    notificationWriteQueue.current = result.then(() => undefined)
    return result
  }

  async function markAllNotificationsRead() {
    const write = notificationWriteQueue.current.then(async () => {
      const next = notificationsRef.current.map((item) => ({ ...item, read: true }))
      if (await saveCollection('notifications', next)) {
        notificationsRef.current = next
        setNotifications(next)
      }
    })
    notificationWriteQueue.current = write.catch((error) => {
      setNotice(`Could not update notifications: ${error instanceof Error ? error.message : 'Unexpected error'}`)
    })
    await notificationWriteQueue.current
  }

  async function openNotification(notification) {
    const write = notificationWriteQueue.current.then(async () => {
      const next = notificationsRef.current.map((item) => item.id === notification.id ? { ...item, read: true } : item)
      if (await saveCollection('notifications', next)) {
        notificationsRef.current = next
        setNotifications(next)
      }
    })
    notificationWriteQueue.current = write.catch((error) => {
      setNotice(`Could not update this notification: ${error instanceof Error ? error.message : 'Unexpected error'}`)
    })
    await notificationWriteQueue.current
    setNotificationOpen(false)
    setDetailView({ type: 'notification', data: notification })
  }

  function startTour() {
    const currentStep = availableTourSteps.findIndex((step) => step.page === active)
    setTourStep(currentStep === -1 ? 0 : currentStep)
    setTourOpen(true)
  }

  function selectTourStep(step) {
    const next = Math.min(availableTourSteps.length - 1, Math.max(0, step))
    setTourStep(next)
    setActive(availableTourSteps[next].page)
    setQuery('')
    setInventorySearchQuery('')
    setCategory('All categories')
  }

  function moveTour(direction) {
    selectTourStep(tourStep + direction)
  }

  function navigateToSection(page) {
    if (authRole === 'platform_admin' && page !== 'Recall registry') return
    if (authRole !== 'platform_admin' && page === 'Recall registry') return
    if (authRole === 'staff' && !staffCanAccessPage(page, staffPermissions)) return
    setActive(page)
    setQuery('')
    setInventorySearchQuery('')
    if (tourOpen) {
      const step = availableTourSteps.findIndex((item) => item.page === page)
      if (step !== -1) setTourStep(step)
    }
  }

  function beginAuthAction() {
    if (authActionInProgress.current) return false
    authActionInProgress.current = true
    setAuthBusy(true)
    return true
  }

  function endAuthAction() {
    authActionInProgress.current = false
    setAuthBusy(false)
  }

  async function completeStaffInvitation(user) {
    if (!staffInviteToken || !user.emailVerified) return false
    await apiRequest('/api/team/invitations/accept', {
      method: 'POST',
      body: { token: staffInviteToken },
    })
    setStaffInviteToken('')
    sessionStorage.removeItem('vm-staff-invite')
    await identityPlatformSignOut(identityPlatformAuth)
    setAuthUser(null)
    setAuthRole('owner')
    setStaffPermissions([])
    setActive('Overview')
    setAuthMode('sign-in')
    setAuthMessage('Invitation accepted. Sign in again to access the store.')
    return true
  }

  function verificationActionSettings() {
    const path = staffInviteToken
      ? `/?staffInvite=${encodeURIComponent(staffInviteToken)}`
      : '/'
    return { url: getAuthContinueUrl(path) }
  }

  async function handleAuthSubmit(event) {
    event.preventDefault()
    if (!identityPlatformAuth || !beginAuthAction()) return
    setAuthError('')
    setAccountAlreadyExists(false)
    setAuthMessage('')
    const data = new FormData(event.currentTarget)
    const email = data.get('email')?.toString().trim()
    const password = data.get('password')?.toString()
    try {
      if (authMode === 'sign-up') {
        if (!password || password.length < 12) throw new Error('Use a password with at least 12 characters.')
        allowUnverifiedSession.current = true
        const credential = await createUserWithEmailAndPassword(identityPlatformAuth, email, password)
        const storeName = data.get('store_name')?.toString().trim()
        if (storeName) await updateProfile(credential.user, { displayName: storeName })
        await sendEmailVerification(credential.user, verificationActionSettings())
        await identityPlatformSignOut(identityPlatformAuth)
        setAuthMessage('Check your email to verify your account, then sign in.')
        setAuthMode('sign-in')
      } else if (authMode === 'recovery') {
        await sendPasswordResetEmail(identityPlatformAuth, email, { url: getAuthContinueUrl('/') })
        setAuthMessage('If an account exists for that email, a password reset link has been sent.')
      } else if (authMode === 'update-password') {
        if (!password || password.length < 12) throw new Error('Use a password with at least 12 characters.')
        if (!passwordResetCode) throw new Error('Request a new password reset link to continue.')
        await confirmPasswordReset(identityPlatformAuth, passwordResetCode, password)
        setPasswordResetCode('')
        setAuthMode('sign-in')
        setAuthMessage('Password updated. Sign in with your new password.')
      } else {
        allowUnverifiedSession.current = true
        const credential = await signInWithEmailAndPassword(identityPlatformAuth, email, password)
        if (!credential.user.emailVerified) {
          verificationPendingRef.current = true
          setVerificationPending(true)
          setAuthMessage('Your email is not verified yet. Check the verification email already sent, or request one new email below.')
        } else if (await completeStaffInvitation(credential.user)) {
          return
        }
        allowUnverifiedSession.current = false
      }
    } catch (error) {
      const emailAlreadyInUse = authMode === 'sign-up' && error?.code === 'auth/email-already-in-use'
      setAccountAlreadyExists(emailAlreadyInUse)
      setAuthError(getAuthErrorMessage(error))
      if (authMode === 'sign-up' && identityPlatformAuth?.currentUser && !identityPlatformAuth.currentUser.emailVerified) {
        await identityPlatformSignOut(identityPlatformAuth).catch(() => {})
      }
    } finally {
      allowUnverifiedSession.current = false
      endAuthAction()
    }
  }

  async function resendVerificationEmail() {
    const user = identityPlatformAuth?.currentUser
    if (!user || user.emailVerified) {
      setAuthError('Your sign-in session expired. Sign in again to request a verification email.')
      verificationPendingRef.current = false
      setVerificationPending(false)
      return
    }

    if (!beginAuthAction()) return
    setAuthError('')
    setAuthMessage('')
    try {
      await sendEmailVerification(user, verificationActionSettings())
      await identityPlatformSignOut(identityPlatformAuth)
      verificationPendingRef.current = false
      setVerificationPending(false)
      setAuthMessage('A verification email has been sent. Check your inbox and spam folder before requesting another.')
    } catch (error) {
      setAuthError(getAuthErrorMessage(error))
    } finally {
      endAuthAction()
    }
  }

  async function cancelPendingVerification() {
    if (!identityPlatformAuth || !beginAuthAction()) return
    setAuthError('')
    try {
      await identityPlatformSignOut(identityPlatformAuth)
      verificationPendingRef.current = false
      setVerificationPending(false)
      setAuthMessage('Signed out. Sign in again after verifying your email.')
    } catch (error) {
      setAuthError(getAuthErrorMessage(error))
    } finally {
      endAuthAction()
    }
  }

  async function signOut(message = '') {
    try {
      if (isDevAuthUser(authUser)) clearDevAuthSession()
      if (identityPlatformAuth) await identityPlatformSignOut(identityPlatformAuth)
    } catch (error) {
      setNotice(`Could not sign out: ${error.message}`)
      return
    }
    setSignedIn(false)
    setWorkspaceLoading(false)
    setAuthUser(null)
    setStaffPermissions([])
    setAuthMode('sign-in')
    setAuthError('')
    setAuthMessage(message)
    setStoreName('')
    setMedicines([])
    setSales([])
    setPurchases([])
    setSavedNotes([])
    setNotifications([])
    notificationsRef.current = []
    setOnlineOrders([])
    setAuditEvents([])
    setPrivacyRequests([])
    setPrivacySettings({ customer_retention_months: 24, transaction_retention_months: '', privacy_contact_email: '' })
  }

  function continueAsDevelopmentRole(role) {
    try {
      startDevAuthSession(role)
      setAuthUser(getDevAuthUser())
      const isPlatformAdmin = role === 'platform_admin'
      setAuthRole(isPlatformAdmin ? 'platform_admin' : role === 'staff' ? 'staff' : 'owner')
      setStaffPermissions([])
      setActive(isPlatformAdmin ? 'Recall registry' : 'Overview')
      setStoreName(isPlatformAdmin ? 'Platform administration' : '')
      setSignedIn(true)
      setWorkspaceLoading(!isPlatformAdmin)
      setWorkspaceError('')
      setAuthError('')
      setAuthMessage('')
      setAuthReady(true)
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : isLocalDemoBuild() ? 'Could not start the mock demo session.' : 'Could not start the local development session.')
    }
  }

  async function resetMockData() {
    if (!window.confirm('Reset all synthetic demo data saved on this device?')) return
    try {
      await apiRequest('/api/demo/reset', { method: 'POST', body: {} })
      window.location.reload()
    } catch (error) {
      setNotice(`Could not reset mock data: ${error instanceof Error ? error.message : 'Unexpected error'}`)
    }
  }

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    localStorage.setItem('vm-theme', next)
  }

  function choosePalette(value) {
    setPalette(value)
    localStorage.setItem('vm-palette', value)
    setPaletteOpen(false)
  }

  function printBill(record) {
    setPrintRecord(record)
  }

  async function savePrivacySettings(event) {
    event.preventDefault()
    if (!authUser) return
    const formData = new FormData(event.currentTarget)
    const customerRetention = Number(formData.get('customer_retention_months'))
    const transactionRetentionValue = String(formData.get('transaction_retention_months') || '').trim()
    const transactionRetention = transactionRetentionValue ? Number(transactionRetentionValue) : null
    const privacyContactEmail = String(formData.get('privacy_contact_email') || '').trim()
    if (!Number.isInteger(customerRetention) || customerRetention < 1 || customerRetention > 120) {
      setNotice('Customer retention must be between 1 and 120 months.')
      return
    }
    if (transactionRetention !== null && (!Number.isInteger(transactionRetention) || transactionRetention < 1 || transactionRetention > 1200)) {
      setNotice('Transaction retention must be between 1 and 1200 months, or left unset.')
      return
    }
    try {
      await apiRequest('/api/privacy', {
        method: 'PUT',
        body: {
          customer_retention_months: customerRetention,
          transaction_retention_months: transactionRetention,
          privacy_contact_email: privacyContactEmail || null,
        },
      })
    } catch (error) {
      setNotice(`Could not save privacy settings: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return
    }
    setPrivacySettings({
      customer_retention_months: customerRetention,
      transaction_retention_months: transactionRetention ?? '',
      privacy_contact_email: privacyContactEmail,
    })
    await refreshPrivacyHistory()
    setNotice('Privacy and retention settings saved.')
  }

  async function refreshPrivacyHistory() {
    try {
      const history = await apiRequest('/api/privacy')
      setAuditEvents(history.audit || [])
      setPrivacyRequests(history.requests || [])
    } catch (error) {
      setNotice(`Could not refresh privacy history: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return
    }
  }

  async function eraseCustomerData(request) {
    let result
    try {
      result = await apiRequest('/api/privacy/customer-erasure', {
        method: 'POST',
        body: {
          name: request.name || null,
          phone: request.phone || null,
          verification_method: request.verificationMethod,
          identity_verified: request.identityVerified,
        },
      })
    } catch (error) {
      setNotice(`Could not complete the customer data request: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return false
    }
    try {
      const workspace = await apiRequest('/api/workspace')
      setSales(workspace.data?.sales || [])
    } catch (error) {
      setNotice(`Erasure was processed, but sales could not be refreshed: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return true
    }
    await refreshPrivacyHistory()
    const count = Number(result.records_anonymized) || 0
    setNotice(`${count} transaction record${count === 1 ? '' : 's'} anonymized. Financial transaction fields were retained.`)
    return true
  }

  async function downloadExport(scope, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${scope === 'customer_export' ? 'customer-data' : 'store-data'}-${new Date().toISOString().slice(0, 10)}.json`
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  }

  async function exportStoreData() {
    let payload
    try {
      payload = await apiRequest('/api/privacy/export')
    } catch (error) {
      setNotice(`Could not export store data: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return false
    }
    await refreshPrivacyHistory()
    return downloadExport('store_export', payload)
  }

  async function exportCustomerData(request) {
    let matchingSales
    try {
      matchingSales = await apiRequest('/api/privacy/customer-export', {
        method: 'POST',
        body: {
          name: request.name || null,
          phone: request.phone || null,
          verification_method: request.verificationMethod,
          identity_verified: request.identityVerified,
        },
      })
    } catch (error) {
      setNotice(`Could not export customer data: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return false
    }
    const records = Array.isArray(matchingSales) ? matchingSales : []
    const payload = { exportedAt: new Date().toISOString(), customerSales: records }
    await refreshPrivacyHistory()
    return downloadExport('customer_export', payload)
  }

  async function addMedicine(event) {
    event.preventDefault()
    const item = {
      name: form.name.trim(),
      generic: form.name.trim(),
      brand: form.brand || '—',
      company: form.company,
      category: form.category,
      stock: Number(form.stock) || 0,
      price: Number(form.price) || 0,
      sales: 0,
      expiry: null,
      icon: 'pill',
      tone: 'mint',
      public_listed: Boolean(form.publicListed),
      prescription_required: Boolean(form.prescriptionRequired),
    }
    if (!item.name) return
    let savedMedicine
    try {
      savedMedicine = await apiRequest('/api/medicines', { method: 'POST', body: item })
    } catch (error) {
      setNotice(`Could not add this medicine: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return
    }
    setMedicines([savedMedicine, ...medicines])
    setModal(false)
    setForm({ name: '', brand: '', company: '', category: 'Pain relief', stock: '', price: '', publicListed: false, prescriptionRequired: false })
    setNotice(`${item.name} added to inventory`)
    window.setTimeout(() => setNotice(''), 2800)
  }

  async function saveMedicineLabelInformation(medicine, information) {
    try {
      const updated = await apiRequest(`/api/medicines/${medicine.id}`, {
        method: 'PUT',
        body: {
          name: medicine.name,
          generic: medicine.generic || '',
          brand: medicine.brand || '',
          company: medicine.company || '',
          category: medicine.category || 'Other',
          stock: medicine.stock,
          price: medicine.price,
          sales: medicine.sales,
          expiry: medicine.expiry || null,
          icon: medicine.icon || 'pill',
          tone: medicine.tone || 'mint',
          public_listed: Boolean(medicine.public_listed),
          prescription_required: Boolean(medicine.prescription_required),
          label_information: information,
        },
      })
      setMedicines((current) => current.map((item) => item.id === medicine.id ? updated : item))
      setLabelInfoMedicine(null)
      setNotice(`Manufacturer-label information saved for ${medicine.name}`)
    } catch (error) {
      setNotice(`Could not save medicine information: ${error instanceof Error ? error.message : 'Unexpected error'}`)
    }
  }

  async function deleteMedicine(id) {
    const item = medicines.find((medicine) => medicine.id === id)
    try {
      await apiRequest(`/api/medicines/${id}`, { method: 'DELETE' })
    } catch (error) {
      setNotice(`Could not remove this medicine: ${error instanceof Error ? error.message : 'Unexpected error'}`)
      return
    }
    setMedicines((current) => current.filter((medicine) => medicine.id !== id))
    setNotice(`${item?.name || 'Medicine'} removed from inventory`)
    window.setTimeout(() => setNotice(''), 2800)
  }

  async function toggleMedicineListing(id, publicListed) {
    const medicine = medicines.find((item) => item.id === id)
    if (!medicine) return
    try {
      const updated = await apiRequest(`/api/medicines/${id}`, {
        method: 'PUT',
        body: {
          name: medicine.name,
          generic: medicine.generic || '',
          brand: medicine.brand || '',
          company: medicine.company || '',
          category: medicine.category || 'Other',
          stock: medicine.stock,
          price: medicine.price,
          sales: medicine.sales,
          expiry: medicine.expiry || null,
          icon: medicine.icon || 'pill',
          tone: medicine.tone || 'mint',
          public_listed: publicListed,
          prescription_required: medicine.prescription_required,
        },
      })
      setMedicines((current) => current.map((item) => item.id === id ? updated : item))
      setNotice(updated.image_cleanup_warning
        || (publicListed ? `${medicine.name} is listed in the public store.` : `${medicine.name} was removed from the public store.`))
    } catch (error) {
      setNotice(`Could not update public listing: ${error instanceof Error ? error.message : 'Unexpected error'}`)
    }
  }

  async function uploadMedicinePhoto(id, file) {
    try {
      const updated = await apiRequest(`/api/medicines/${id}/image`, { method: 'PUT', body: file })
      setMedicines((current) => current.map((item) => item.id === id ? updated : item))
      setNotice(updated.image_cleanup_warning || `Product photo saved for ${updated.name}.`)
    } catch (error) {
      setNotice(`Could not upload this product photo: ${error instanceof Error ? error.message : 'Unexpected error'}`)
    }
  }

  async function removeMedicinePhoto(id) {
    try {
      const updated = await apiRequest(`/api/medicines/${id}/image`, { method: 'DELETE' })
      setMedicines((current) => current.map((item) => item.id === id ? updated : item))
      setNotice(updated.image_cleanup_warning || `Product photo removed for ${updated.name}.`)
    } catch (error) {
      setNotice(`Could not remove this product photo: ${error instanceof Error ? error.message : 'Unexpected error'}`)
    }
  }

  async function saveNote(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = data.get('medicine')?.toString().trim()
    if (!name) return
    const next = [{ name, company: data.get('company')?.toString() || 'Not specified', date: new Date().toLocaleDateString('en-IN'), status: 'To review' }, ...savedNotes]
    if (!await saveCollection('notes', next)) return
    setSavedNotes(next)
    event.currentTarget.reset()
  }

  function openTransaction(type, supplier = '', medicineId = null) {
    if (authRole === 'staff' && type === 'sale' && !staffPermissions.includes('sales')) {
      setNotice('The store owner has not granted sales access.')
      return
    }
    setSelectedSupplier(supplier)
    setTransactionModal({ type, medicineId })
  }

  async function saveTransaction(transaction) {
    if (authRole === 'staff' && transaction.type === 'sale' && !staffPermissions.includes('sales')) {
      setNotice('The store owner has not granted sales access.')
      return false
    }
    if (authRole === 'staff' && transaction.type !== 'sale') {
      setNotice('Sales staff can record sales only. Ask the store owner to record purchases.')
      return false
    }
    const medicine = medicines.find((item) => item.id === Number(transaction.medicineId))
    if (!medicine) return false
    if (transaction.type === 'sale' && medicine.prescription_required && (authRole !== 'owner' || !transaction.pharmacistReviewCompleted)) {
      setNotice('A responsible pharmacist must review prescription requirements and eligibility before this sale.')
      return false
    }
    const quantity = Number(transaction.quantity)
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      setNotice('Enter a whole quantity greater than zero.')
      return false
    }
    if (transaction.type === 'sale' && quantity > medicine.stock) {
      setNotice(`Only ${medicine.stock} units of ${medicine.name} are currently in stock`)
      window.setTimeout(() => setNotice(''), 3500)
      return false
    }
    const customer = String(transaction.customer || '').trim().slice(0, 100)
    const phone = String(transaction.phone || '').trim().slice(0, 32)
    if (transaction.type === 'sale' && (customer || phone) && !privacySettings.privacy_contact_email) {
      setNotice('Configure a monitored privacy contact email before saving customer details.')
      return false
    }
    if (transaction.type === 'sale' && (customer || phone) && !transaction.customerConsent) {
      setNotice('Confirm the customer agreed before saving their contact details.')
      return false
    }

    let result
    try {
      result = await apiRequest('/api/transactions', {
        method: 'POST',
        body: {
          type: transaction.type,
          medicineId: medicine.id,
          quantity,
          unitPrice: Number(transaction.unitPrice),
          customer: customer || null,
          phone: phone || null,
          customerConsent: Boolean(transaction.customerConsent),
          pharmacistReviewCompleted: Boolean(transaction.pharmacistReviewCompleted),
        },
      })
    } catch (requestError) {
      setNotice(`Could not record this transaction: ${requestError instanceof Error ? requestError.message : 'Network error'}`)
      return false
    }
    const record = result.transaction
    let notificationFailures = 0
    if (transaction.type === 'purchase') {
      const next = [record, ...purchases]
      setPurchases(next)
      setMedicines(medicines.map((item) => item.id === medicine.id ? result.medicine : item))
      const notificationSaved = authRole !== 'owner' || await addNotification({
        kind: 'purchase',
        title: `Purchase received: ${medicine.name}`,
        detail: `${quantity} units from ${record.company} · ${money(record.amount)}`,
        page: 'Purchases',
        createdAt: new Date().toISOString(),
      })
      if (!notificationSaved) notificationFailures += 1
    } else {
      if (authRole === 'owner') setSales([record, ...sales])
      setMedicines(medicines.map((item) => item.id === medicine.id ? result.medicine : item))
      const notificationSaved = authRole !== 'owner' || await addNotification({
        kind: 'sale',
        title: `Sale recorded: ${medicine.name}`,
        detail: `${quantity} units · ${money(record.amount)}`,
        page: 'Sales',
        createdAt: new Date().toISOString(),
      })
      if (!notificationSaved) notificationFailures += 1
    }
    if (authRole === 'owner' && transaction.type === 'sale' && medicine.stock - quantity <= 20) {
      const notificationSaved = await addNotification({
        kind: 'stock',
        title: `${medicine.name} is running low`,
        detail: `${medicine.stock - quantity} units remain after this sale.`,
        page: medicine.stock - quantity === 0 ? 'Out of stock' : 'Inventory',
        createdAt: new Date().toISOString(),
      })
      if (!notificationSaved) notificationFailures += 1
    }
    setTransactionModal(null)
    setNotice(notificationFailures
      ? `${transaction.type === 'purchase' ? 'Purchase' : 'Sale'} saved, but a notification could not be saved.`
      : `${transaction.type === 'purchase' ? 'Purchase' : 'Sale'} recorded for ${medicine.name}`)
    window.setTimeout(() => setNotice(''), 2800)
    return true
  }

  if (!authReady) return <main className="auth-page auth-loading"><p>Checking your secure session…</p></main>

  if (signedIn && workspaceLoading) return <main className="auth-page auth-loading"><p>Loading your private store workspace…</p></main>

  if (signedIn && workspaceError) return <main className="auth-page auth-loading"><section className="auth-form-wrap"><h2>Store data unavailable</h2><p className="auth-alert auth-alert-error">{workspaceError}</p><button className="primary-button auth-submit" onClick={() => window.location.reload()}>Retry</button>{import.meta.env.DEV && devAuthEnabled && import.meta.env.VITE_LOCAL_DEMO_DATA === 'true' && <button className="text-button" onClick={() => continueAsDevelopmentRole('owner')}>{isLocalDemoBuild() ? 'Continue with local mock data' : 'Continue with local development demo'}</button>}<button className="text-button" onClick={signOut}>Sign out</button></section></main>

  if (!signedIn) return <main className={`auth-page ${theme === 'dark' ? 'dark-theme' : ''} palette-${palette}`}>
    <section className="auth-story">
      <div className="auth-top"><Brand /><div className="auth-top-actions"><span className="secure-label"><span className="secure-dot" /> YOUR STORE, IN GOOD HEALTH</span><button className="icon-button theme-toggle" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} onClick={toggleTheme}><Icon name={theme === 'light' ? 'moon' : 'sun'} size={18} /></button></div></div>
      <div className="auth-message">
        <div className="eyebrow"><span className="eyebrow-line" /> A BETTER WAY TO CARE</div>
        <h1>Good health<br />starts <em>here.</em></h1>
        <p>One thoughtful workspace for your inventory, customers, and every little detail that keeps your pharmacy moving.</p>
        <div className="auth-highlights">
          <div className="highlight-item"><span className="highlight-icon"><Icon name="box" size={17} /></span><span>Know your stock, at a glance</span></div>
          <div className="highlight-item"><span className="highlight-icon"><Icon name="trend" size={17} /></span><span>Make every sale count</span></div>
        </div>
      </div>
      <div className="auth-illustration" aria-hidden="true">
        <div className="orbit orbit-one"></div><div className="orbit orbit-two"></div>
        <div className="med-box med-box-back"><span>DAILY CARE</span><b>VITAMIN C</b><i>500 mg</i></div>
        <div className="med-bottle"><div className="bottle-cap"></div><div className="bottle-label"><b>V<span>+</span></b><small>WELLNESS<br />FORMULA</small></div></div>
        <div className="med-box med-box-front"><span>EVERYDAY ESSENTIALS</span><b>CARE,</b><b>MADE SIMPLE.</b><i>VENKATESWARA</i></div>
        <div className="floating-pill"><span></span></div><div className="floating-cross">+</div>
      </div>
      <div className="auth-bottom"><span>CAREFULLY RUN. THOUGHTFULLY STOCKED.</span><span>EST. WITH CARE · HYDERABAD</span></div>
    </section>
    <section className="auth-panel">
      <div className="auth-form-wrap">
        <div className="mobile-brand"><Brand /></div>
        <span className="form-kicker">WELCOME TO YOUR WORKSPACE</span>
        <h2>{authMode === 'sign-up' ? 'Create your store account' : authMode === 'recovery' ? 'Reset your password' : authMode === 'update-password' ? 'Choose a new password' : 'Store owner and staff sign in'}</h2>
        <p className="form-description">{authMode === 'sign-up' ? 'Create a private workspace for your store.' : 'Sign in with your assigned account. Your verified role determines which store pages and records you can access.'}</p>
        <div className="auth-palette-picker" aria-label="Choose your color theme">
          <span>Choose your color theme</span>
          <div>{paletteOptions.map(([value, label, color]) => <button key={value} type="button" className={palette === value ? 'selected' : ''} aria-label={`${label} color theme`} aria-pressed={palette === value} onClick={() => choosePalette(value)}><i style={{ background: color }} />{label}{palette === value && <Icon name="check" size={13} />}</button>)}</div>
        </div>
        {!isIdentityPlatformConfigured && !devAuthEnabled && <p className="auth-alert auth-alert-error">Secure sign-in is unavailable until the Google Identity Platform web API key, auth domain, project ID, and app ID are configured. Copy <code>.env.example</code> to <code>.env.local</code> and set all four values.</p>}
        {devAuthEnabled && <p className="auth-alert" role="note">{isLocalDemoBuild() ? 'Mock demo mode is enabled. These are synthetic roles and local-only records; do not enter real information.' : 'Local development sign-in is enabled. It is not a real account and must only be used with a local development API and test data.'}</p>}
        {authError && <p className="auth-alert auth-alert-error" role="alert">{authError}</p>}
        {accountAlreadyExists && <div className="auth-existing-account-actions">
          <button type="button" onClick={() => { setAuthMode('sign-in'); setAuthError(''); setAccountAlreadyExists(false); setAuthMessage('Sign in with the email already registered to your account.') }}>Go to sign in</button>
          <button type="button" onClick={() => { setAuthMode('recovery'); setAuthError(''); setAccountAlreadyExists(false); setAuthMessage('Enter the account email and we will send a password reset link if it exists.') }}>Reset password</button>
        </div>}
        {authMessage && <p className="auth-alert" role="status">{authMessage}</p>}
        {verificationPending ? <div className="auth-form">
          <button className="primary-button auth-submit" type="button" onClick={resendVerificationEmail} disabled={authBusy || !isIdentityPlatformConfigured}>{authBusy ? 'Please wait…' : 'Send verification email'} <Icon name="arrow" size={17} /></button>
          <button className="text-button" type="button" onClick={cancelPendingVerification} disabled={authBusy}>Sign out</button>
        </div> : <form className="auth-form" onSubmit={handleAuthSubmit}>
          {authMode === 'sign-up' && <><label htmlFor="store-name">Store name</label><input id="store-name" name="store_name" type="text" maxLength="120" autoComplete="organization" required /></>}
          {authMode !== 'update-password' && <><label htmlFor="email">Email address</label><input id="email" name="email" type="email" autoComplete="email" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} required /></>}
          {authMode !== 'recovery' && <><div className="password-label"><label htmlFor="password">{authMode === 'update-password' ? 'New password' : 'Password'}</label>{authMode === 'sign-in' && <button type="button" onClick={() => { setAuthMode('recovery'); setAuthError(''); setAuthMessage('') }}>Forgot password?</button>}</div><input id="password" name="password" type="password" autoComplete={authMode === 'sign-in' ? 'current-password' : 'new-password'} minLength="12" required />{(authMode === 'sign-up' || authMode === 'update-password') && <small className="auth-password-hint">Use at least 12 characters. Choose a unique password.</small>}</>}
          <button className="primary-button auth-submit" type="submit" disabled={authBusy || !isIdentityPlatformConfigured || (authMode === 'update-password' && !passwordResetCode)}>{authBusy ? 'Please wait…' : authMode === 'sign-up' ? 'Create account' : authMode === 'recovery' ? 'Send reset link' : authMode === 'update-password' ? 'Update password' : 'Sign in'} <Icon name="arrow" size={17} /></button>
        </form>}
        {!verificationPending && authMode === 'sign-in' && <button className="phone-otp-signin-link" type="button" onClick={() => setPhoneOtpOpen(true)} disabled={!isIdentityPlatformConfigured}>Sign in with phone OTP</button>}
        {!verificationPending && <div className="signup-prompt">{authMode === 'sign-in' ? <>New to Venkateswara? <button type="button" onClick={() => { setAuthMode('sign-up'); setAuthError(''); setAuthMessage('') }}>Create an account</button></> : <button type="button" onClick={() => { setAuthMode('sign-in'); setAuthError(''); setAuthMessage('') }}>Back to sign in</button>}</div>}
        {devAuthEnabled && !verificationPending && <div className="dev-auth-actions"><button className="text-button" type="button" onClick={() => continueAsDevelopmentRole('owner')}>{isLocalDemoBuild() ? 'Continue as mock store owner' : 'Continue as local development store owner'}</button><button className="text-button" type="button" onClick={() => continueAsDevelopmentRole('staff')}>{isLocalDemoBuild() ? 'Continue as mock sales staff' : 'Continue as local development sales staff'}</button><button className="text-button" type="button" onClick={() => continueAsDevelopmentRole('platform_admin')}>{isLocalDemoBuild() ? 'Continue as mock platform admin' : 'Continue as local development platform admin'}</button></div>}
        {!verificationPending &&         <a className="customer-store-link" href="/shop">Customer store: browse pharmacies and medicines</a>}
        <div className="auth-trust"><Icon name="check" size={15} /> A calmer way to run your medical store.</div>
      </div>
      <footer className="auth-footer"><span>© 2026 Venkateswara Medical Store</span><a href="mailto:support@venkateswaramedical.com">Need a hand?</a></footer>
    </section>
    {phoneOtpOpen && <PhoneOtpSignIn
      onAuthAttempt={(pending) => { allowUnverifiedSession.current = pending }}
      onClose={() => setPhoneOtpOpen(false)}
      onSuccess={() => setPhoneOtpOpen(false)}
    />}
    {notice && <div className="toast"><span className="toast-check"><Icon name="check" size={15} /></span>{notice}</div>}
  </main>

  return <div className={`app-shell ${theme === 'dark' ? 'dark-theme' : ''} palette-${palette}`}>
    <aside className="sidebar">
      <div className="sidebar-brand"><Brand /></div>
      <div className="sidebar-nav">
        {authRole === 'platform_admin' ? <div className="nav-group">
          <div className="nav-group-label">ADMINISTRATION</div>
          <button className={`nav-item ${active === 'Recall registry' ? 'active' : ''}`} onClick={() => navigateToSection('Recall registry')}>
            <Icon name="alert" size={17} /><span>Recall registry</span>
          </button>
        </div> : navGroups.filter((group) => authRole === 'owner' || group.items.some(([label]) => staffCanAccessPage(label, staffPermissions))).map((group) => <div className="nav-group" key={group.label}>
          <div className="nav-group-label">{group.label}</div>
          {group.items.filter(([label]) => authRole === 'owner' || staffCanAccessPage(label, staffPermissions)).map(([label, icon]) => <button key={label} className={`nav-item ${active === label ? 'active' : ''}`} onClick={() => navigateToSection(label)}>
            <Icon name={icon} size={17} /><span>{label}</span>
            {label === 'Out of stock' && outOfStock.length > 0 && <span className="nav-count">{outOfStock.length}</span>}
            {label === 'Online orders' && <span className="nav-count nav-count-green">{onlineOrders.length}</span>}
            {label === 'Notifications' && unreadNotifications > 0 && <span className="nav-count">{unreadNotifications > 9 ? '9+' : unreadNotifications}</span>}
          </button>)}
        </div>)}
      </div>
      <div className="sidebar-bottom">
        <div className="help-card"><button type="button" aria-label="Get help" aria-expanded={pageGuideOpen} onClick={() => setPageGuideOpen(true)}><Icon name="spark" size={15} /> Get help <Icon name="arrow" size={13} /></button></div>
        <div className="sidebar-copyright">VENKATESWARA · MADE WITH CARE</div>
      </div>
    </aside>

    <main className="main-panel">
      {syntheticEnvironmentState === 'synthetic' && <div className="synthetic-test-banner" role="status">SYNTHETIC TEST ENVIRONMENT — use dummy customer, order, and medical data only. Review and completion actions are simulations; they do not authorize dispensing.</div>}
      {syntheticEnvironmentState === 'unavailable' && <div className="synthetic-test-banner is-error" role="alert">Cannot verify this environment’s test-data status. Do not enter real or sensitive customer/medical data until the API status is available.</div>}
      <header className="topbar">
        <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>{active}</strong></div>
        <div className="topbar-actions">
          <span className="today-label">{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
          {authRole !== 'platform_admin' && <button className="icon-button" aria-label="Refresh workspace data" title="Refresh workspace data" onClick={() => void workspaceRefreshRef.current?.()}><Icon name="refresh" size={18} /></button>}
          {authRole !== 'platform_admin' && <button className="tour-button" onClick={startTour} aria-label={`Tour this section: ${active}`} aria-expanded={tourOpen}><span className="tour-button-icon"><Icon name="compass" size={16} /><i><Icon name="spark" size={9} /></i></span><span className="tour-button-copy"><strong>Tour section</strong></span><Icon name="arrow" size={14} /></button>}
          {isDevAuthUser(authUser) && isLocalDemoMode() && <button className="text-button" type="button" onClick={() => void resetMockData()}>Reset mock data</button>}
          <button className="icon-button theme-toggle" aria-label="Toggle color theme" title="Toggle color theme" onClick={toggleTheme}><Icon name={theme === 'light' ? 'moon' : 'sun'} size={18} /></button>
          <div className="palette-wrap" ref={paletteRef}>
            <button className="icon-button" aria-label="Choose color palette" aria-expanded={paletteOpen} title="Choose color palette" onClick={() => setPaletteOpen(!paletteOpen)}><Icon name="palette" size={18} /></button>
            {paletteOpen && <div className="palette-menu"><strong>Workspace colors</strong><span>Choose an accent palette</span>{paletteOptions.map(([value, label, color]) => <button key={value} className={palette === value ? 'selected' : ''} onClick={() => choosePalette(value)}><i style={{ background: color }}></i>{label}{palette === value && <Icon name="check" size={14} />}</button>)}</div>}
          </div>
          {authRole === 'owner' && <div className="notification-wrap" ref={notificationRef}>
            <button className="icon-button notification-button" aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`} aria-expanded={notificationOpen} title="Notifications" onClick={() => setNotificationOpen(!notificationOpen)}><Icon name="bell" size={18} />{unreadNotifications > 0 && <span className="notification-count">{unreadNotifications > 9 ? '9+' : unreadNotifications}</span>}</button>
            {notificationOpen && <NotificationPopover notifications={notifications} onOpen={openNotification} onViewAll={() => { setNotificationOpen(false); setActive('Notifications') }} onMarkAllRead={markAllNotificationsRead} />}
          </div>}
          <div className="profile-wrap" ref={profileRef}>
            <button className="profile-button" aria-expanded={profileOpen} onClick={() => setProfileOpen(!profileOpen)} aria-label="Open profile menu"><span className="profile-avatar">{(authUser?.email || 'S').slice(0, 1).toUpperCase()}</span><span className="profile-copy"><strong>{storeName}</strong><small>{authRole === 'staff' ? 'Sales staff' : authRole === 'platform_admin' ? 'Platform admin' : 'Store owner'}</small></span></button>
            {profileOpen && <div className="profile-menu"><strong>{storeName}</strong><span>{authUser?.email}</span>{authRole !== 'platform_admin' && <button onClick={() => { setProfileOpen(false); setPhoneVerificationOpen(true) }}>Phone verification</button>}{authRole === 'owner' && <button onClick={() => { setProfileOpen(false); navigateToSection('Privacy & data') }}><Icon name="users" size={15} /> Privacy & data</button>}<button onClick={() => { setProfileOpen(false); void signOut() }}><Icon name="logout" size={15} /> Sign out</button></div>}
          </div>
        </div>
      </header>

      <div className="page-content">
        {isDevAuthUser(authUser) && <div className="demo-data-banner" role="note">
          <strong>{isLocalDemoMode() ? 'MOCK DEMO ONLY' : 'LOCAL TEST DATA'}</strong>
          <span>{isLocalDemoMode()
            ? 'Records and changes are synthetic and saved only on this device. No order, SMS, push, payment, or AI provider is contacted. Do not enter real information or fulfill demo requests.'
            : 'Use synthetic records only. Do not enter real customer information or fulfill test requests.'}</span>
        </div>}
        {active === 'Overview' && <Overview medicines={medicines} sales={sales} stockCount={stockCount} lowStock={lowStock} outOfStock={outOfStock} orderCount={onlineOrders.length} setActive={navigateToSection} onNewSale={() => openTransaction('sale')} canRecordSale={authRole === 'owner' || staffPermissions.includes('sales')} isStaff={authRole === 'staff'} />}
        {(active === 'Inventory' || active === 'Out of stock') && <Inventory medicines={filteredMedicines} query={query} setQuery={setQuery} onSearch={() => setInventorySearchQuery(query)} category={category} setCategory={setCategory} sort={sort} setSort={setSort} isOut={active === 'Out of stock'} isDemoMode={isDevAuthUser(authUser)} onAdd={() => setModal(true)} onDelete={deleteMedicine} onTogglePublic={toggleMedicineListing} onUploadImage={uploadMedicinePhoto} onRemoveImage={removeMedicinePhoto} onEditLabelInformation={setLabelInfoMedicine} canManageInventory={authRole === 'owner'} canManagePublic={authRole === 'owner'} />}
        {active === 'Sales' && authRole === 'owner' && <Transactions kind="Sales" records={sales} onRecord={() => openTransaction('sale')} />}
        {active === 'Sales' && authRole === 'staff' && <StaffSales medicines={medicines} canViewInventory={staffPermissions.includes('inventory')} onRecord={() => openTransaction('sale')} onSearchInventory={() => navigateToSection('Inventory')} onViewOutOfStock={() => navigateToSection('Out of stock')} />}
        {active === 'Bills' && authRole === 'owner' && <Bills sales={sales} purchases={purchases} onPrintBill={printBill} onRecordSale={() => openTransaction('sale')} onRecordPurchase={() => openTransaction('purchase')} />}
        {active === 'Purchases' && authRole === 'owner' && <Transactions kind="Purchases" records={purchases} onRecord={() => openTransaction('purchase')} />}
        {active === 'Online orders' && authRole === 'owner' && <StorefrontAdmin />}
        {active === 'Feature status' && authRole === 'owner' && <StoreFeatureAvailability />}
        {active === 'Profile' && authRole === 'owner' && <StorefrontProfile />}
        {active === 'Customer chat' && authRole === 'owner' && <StorefrontChatInbox />}
        {active === 'Calendar' && authRole === 'owner' && <CalendarPage offset={calendarOffset} setOffset={setCalendarOffset} orders={onlineOrders} sales={sales} purchases={purchases} onOpenPage={setActive} />}
        {active === 'Notifications' && authRole === 'owner' && <NotificationsPage notifications={notifications} onOpen={openNotification} onMarkAllRead={markAllNotificationsRead} />}
        {active === 'Customer history' && authRole === 'owner' && <Customers sales={sales} onStartNewSale={() => { setActive('Sales'); openTransaction('sale') }} />}
        {active === 'Team access' && authRole === 'owner' && <TeamAccess />}
        {active === 'New medicines' && authRole === 'owner' && <NewMedicines onSave={saveNote} notes={savedNotes} />}
        {active === 'Reports' && authRole === 'owner' && <Reports stockCount={stockCount} sales={sales} purchases={purchases} onOpenInventory={() => navigateToSection('Inventory')} />}
        {active === 'AI insights' && authRole === 'owner' && <Insights medicines={medicines} lowStock={lowStock} outOfStock={outOfStock} onSelectInsight={(insight) => setDetailView({ type: 'insight', data: insight })} />}
        {active === 'Connections' && authRole === 'owner' && <Connections medicines={medicines} onPurchase={(company, medicineId) => openTransaction('purchase', company, medicineId)} />}
        {active === 'Privacy & data' && authRole === 'owner' && <PrivacyPage
          storeName={storeName}
          privacySettings={privacySettings}
          auditEvents={auditEvents}
          privacyRequests={privacyRequests}
          onSaveSettings={savePrivacySettings}
          onEraseCustomer={eraseCustomerData}
          onExportStore={exportStoreData}
          onExportCustomer={exportCustomerData}
        />}
        {active === 'Recall registry' && authRole === 'platform_admin' && <PlatformAdmin />}
      </div>
    </main>
    {phoneVerificationOpen && <PhoneVerification user={authUser} onClose={() => setPhoneVerificationOpen(false)} />}
    {modal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(false) }}><form className="medicine-modal" onSubmit={addMedicine}>
      <div className="modal-heading"><div><span className="section-eyebrow">INVENTORY</span><h2>Add a medicine</h2></div><button type="button" className="icon-button" onClick={() => setModal(false)} aria-label="Close"><Icon name="close" /></button></div>
      <label>Medicine name<input autoFocus required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Paracetamol 500mg" /></label>
      <div className="form-row"><label>Brand<input value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} placeholder="Brand name" /></label><label>Company<input value={form.company} onChange={(event) => setForm({ ...form, company: event.target.value })} placeholder="Manufacturer" /></label></div>
      <div className="form-row"><label>Category<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{['Pain relief', 'Antibiotic', 'Vitamin', 'Allergy', 'Diabetes', 'Other'].map((value) => <option key={value}>{value}</option>)}</select></label><label>Units in stock<input type="number" min="0" value={form.stock} onChange={(event) => setForm({ ...form, stock: event.target.value })} placeholder="0" /></label></div>
      <label>Unit price<input type="number" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} placeholder="₹ 0.00" /></label>
      {authRole === 'owner' && <><label className="privacy-consent"><input type="checkbox" checked={Boolean(form.publicListed)} onChange={(event) => setForm({ ...form, publicListed: event.target.checked })} /><span>List this medicine in the customer catalog when the public storefront is enabled.</span></label><label className="privacy-consent"><input type="checkbox" checked={Boolean(form.prescriptionRequired)} onChange={(event) => setForm({ ...form, prescriptionRequired: event.target.checked })} /><span>Prescription required. Only synthetic testing may simulate review; production dispensing remains disabled.</span></label></>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setModal(false)}>Cancel</button><button type="submit" className="primary-button"><Icon name="plus" size={16} /> Add to inventory</button></div>
    </form></div>}
    {labelInfoMedicine && <MedicineLabelInformationDialog medicine={labelInfoMedicine} isDemoMode={isDevAuthUser(authUser)} onClose={() => setLabelInfoMedicine(null)} onSave={saveMedicineLabelInformation} />}
    {detailView && <DetailDialog detail={detailView} onClose={() => setDetailView(null)} onNavigate={(page) => {
      if (page === 'Out of stock') {
        setQuery('')
        setCategory('All categories')
      }
      navigateToSection(page)
    }} />}
    {transactionModal && <TransactionDialog type={transactionModal.type} medicines={medicines} initialCompany={selectedSupplier} initialMedicineId={transactionModal.medicineId} privacySettings={privacySettings} allowCustomerDetails={authRole === 'owner'} allowPrescriptionSales={authRole === 'owner'} onClose={() => setTransactionModal(null)} onOpenPrivacySettings={() => { setTransactionModal(null); navigateToSection('Privacy & data') }} onSave={saveTransaction} />}
    {tourOpen && <TourDialog step={tourStep} steps={availableTourSteps} onMove={moveTour} onClose={() => setTourOpen(false)} />}
    {pageGuideOpen && <PageGuideDialog page={active} onClose={() => setPageGuideOpen(false)} />}
    {printRecord && <PrintableBill record={printRecord} />}
    {notice && <div className="toast"><span className="toast-check"><Icon name="check" size={15} /></span>{notice}</div>}
  </div>
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="section-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}

function Overview({ medicines, sales, stockCount, lowStock, outOfStock, orderCount, setActive, onNewSale, canRecordSale, isStaff }) {
  const saleableCount = medicines.filter((medicine) => medicine.stock > 0 && (!isStaff || !medicine.prescription_required)).length
  const [salesRange, setSalesRange] = useState('7d')
  const now = new Date()
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const todayKey = getLocalDateKey(today)
  const rangeLabels = { '7d': 'Last 7 days', '1m': 'Last 1 month', '12m': 'Last 12 months' }
  const rangeOptions = [
    { value: '7d', label: rangeLabels['7d'], description: 'Daily totals for the past week' },
    { value: '1m', label: rangeLabels['1m'], description: 'Weekly totals for the past month' },
    { value: '12m', label: rangeLabels['12m'], description: 'Monthly totals for the past year' },
  ]
  const rangeStart = new Date(today)
  if (salesRange === '7d') rangeStart.setDate(rangeStart.getDate() - 6)
  else if (salesRange === '1m') rangeStart.setDate(rangeStart.getDate() - 29)
  else {
    rangeStart.setDate(1)
    rangeStart.setMonth(rangeStart.getMonth() - 11)
  }
  const rangeEnd = new Date(today)
  rangeEnd.setDate(rangeEnd.getDate() + 1)
  const rangeSales = sales.map((sale) => {
    const date = new Date(sale.createdAt || sale.date)
    return { date, amount: Number(sale.amount || 0) }
  }).filter((sale) => !Number.isNaN(sale.date.getTime()) && sale.date >= rangeStart && sale.date < rangeEnd)
  const bucketCount = salesRange === '7d' ? 7 : salesRange === '1m' ? 5 : 12
  const chartBuckets = Array.from({ length: bucketCount }, (_, index) => {
    const date = new Date(rangeStart)
    if (salesRange === '7d') date.setDate(rangeStart.getDate() + index)
    else if (salesRange === '1m') date.setDate(rangeStart.getDate() + index * 7)
    else date.setMonth(rangeStart.getMonth() + index)
    const amount = rangeSales.reduce((sum, sale) => {
      const bucketIndex = salesRange === '7d'
        ? Math.floor((sale.date - rangeStart) / 86_400_000)
        : salesRange === '1m'
          ? Math.floor((sale.date - rangeStart) / (7 * 86_400_000))
          : (sale.date.getFullYear() - rangeStart.getFullYear()) * 12 + sale.date.getMonth() - rangeStart.getMonth()
      return bucketIndex === index ? sum + sale.amount : sum
    }, 0)
    return { date, amount }
  })
  const chartValues = chartBuckets.map((bucket) => bucket.amount)
  const chartMax = Math.max(1, ...chartValues)
  const todaySales = sales.filter((sale) => getLocalDateKey(sale.createdAt || sale.date) === todayKey).reduce((sum, sale) => sum + Number(sale.amount || 0), 0)
  const rangeTotal = rangeSales.reduce((sum, sale) => sum + sale.amount, 0)
  const bestMedicine = medicines.slice().sort((a, b) => b.sales - a.sales)[0]
  return <>
    <PageHeading eyebrow={now.toLocaleDateString('en-IN', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase()} title={<>A good day to <em>take care.</em></>} description={isStaff ? 'Check current stock and record a sale. Financial history and customer details are restricted to the store owner.' : 'A clear view of your store activity.'} action={canRecordSale && <button className="primary-button" onClick={onNewSale} disabled={!saleableCount}><Icon name="plus" size={16} /> Record a sale</button>} />
    <div className="stats-grid" data-tour-target="Overview">
      {isStaff ? <>
        <StatCard label="Medicines listed" value={medicines.length.toLocaleString('en-IN')} change="In this store" caption="select to search stock" icon="box" tone="mint" onClick={() => setActive('Inventory')} />
        <StatCard label="Units in stock" value={stockCount.toLocaleString('en-IN')} change="Across listed medicines" caption="select to review inventory" icon="box" tone="blue" onClick={() => setActive('Inventory')} />
        <StatCard label="Needs attention" value={String(lowStock.length + outOfStock.length).padStart(2, '0')} change={`${outOfStock.length} out of stock`} caption="select to review stock" icon="alert" tone="peach" onClick={() => setActive('Out of stock')} />
        {canRecordSale && <StatCard label="Sale entry" value="Ready" change="Current sales only" caption="select to record a sale" icon="trend" tone="lavender" onClick={() => setActive('Sales')} />}
      </> : <>
        <StatCard label="Today's sales" value={money(todaySales)} change="Recorded today" caption={`${sales.filter((sale) => getLocalDateKey(sale.createdAt || sale.date) === todayKey).length} sales`} icon="trend" tone="mint" onClick={() => setActive('Sales')} />
        <StatCard label="Items in stock" value={stockCount.toLocaleString('en-IN')} change={`${medicines.length} medicines`} caption="across all categories" icon="box" tone="blue" onClick={() => setActive('Inventory')} />
        <StatCard label="Needs attention" value={String(lowStock.length + outOfStock.length).padStart(2, '0')} change={`${outOfStock.length} out of stock`} caption="restock when you can" icon="alert" tone="peach" onClick={() => setActive('Out of stock')} />
        <StatCard label="Online orders" value={String(orderCount).padStart(2, '0')} change="Connected provider data" caption="no channel connected" icon="globe" tone="lavender" onClick={() => setActive('Online orders')} />
      </>}
    </div>
    {!isStaff && <section className="panel prescription-review-dashboard-card">
      <div><span className="panel-kicker">SYNTHETIC TESTS · NOT CLINICAL REVIEW</span><h2>Prescription review simulation</h2><p>{isLocalDemoBuild() ? 'Open Online orders to view synthetic review records and test local-only mock decisions. No prescription image is uploaded, extracted, or clinically reviewed.' : <>Open Online orders to simulate test-only prescription workflow states. Development and allowlisted staging only; mock decisions do not verify a pharmacist or authorize dispensing. Production keeps this workflow disabled via <code>FEATURE_PRESCRIPTION_SCAN</code>.</>}</p></div>
      <div className="prescription-review-dashboard-actions">
        <button type="button" className="secondary-button" onClick={() => setActive('Online orders')}>Open Online orders <Icon name="arrow" size={14} /></button>
        <button type="button" className="secondary-button" onClick={() => setActive('Feature status')}>View feature status <Icon name="arrow" size={14} /></button>
      </div>
    </section>}
    <div className={`overview-grid ${isStaff ? 'overview-grid-staff' : ''}`}>
      {!isStaff && <section className="panel sales-panel">
        <div className="panel-heading"><div><span className="panel-kicker">A LITTLE PERSPECTIVE</span><h2>Sales at a glance</h2></div><FilterSelect label="Filter dashboard sales by date range" value={salesRange} options={rangeOptions} onChange={setSalesRange} className="sales-range-filter" /></div>
        <div className="sales-total"><strong>{money(rangeTotal)}</strong><small>recorded {rangeLabels[salesRange].toLowerCase()}</small></div>
        <div className="chart-area"><div className="chart-y-labels"><span>{money(chartMax)}</span><span>{money(Math.round(chartMax * .66))}</span><span>{money(Math.round(chartMax * .33))}</span><span>₹0</span></div><div className="chart-bars">{chartBuckets.map(({ date, amount }, index) => <div className="chart-column" key={index}><div className="chart-bar-wrap"><div className={`chart-bar ${salesRange === '7d' && getLocalDateKey(date) === todayKey ? 'chart-bar-highlight' : ''}`} style={{ height: `${amount ? amount / chartMax * 100 : 0}%` }}><span className="bar-tooltip">{money(amount)}</span></div></div><span className="chart-day">{salesRange === '7d' ? date.toLocaleDateString('en-IN', { weekday: 'short' }) : salesRange === '1m' ? `Week ${index + 1}` : date.toLocaleDateString('en-IN', { month: 'short' })}</span></div>)}</div></div>
        <div className="chart-footer"><span><i className="legend-dot"></i> {rangeLabels[salesRange]}</span><button className="text-button" onClick={() => setActive('Reports')}>View reports <Icon name="arrow" size={14} /></button></div>
      </section>}
      <section className="panel attention-panel">
        <div className="panel-heading"><div><span className="panel-kicker">A FRIENDLY REMINDER</span><h2>Stock to look at</h2></div><button className="more-button" onClick={() => setActive('Out of stock')}>See all <Icon name="arrow" size={14} /></button></div>
        <div className="attention-summary"><div className="attention-counter">{outOfStock.length + lowStock.length}<span>items</span></div><div className="attention-summary-copy"><strong>{outOfStock.length + lowStock.length ? 'Some shelves need a look.' : 'Your stock looks good.'}</strong><span>Based on quantities currently saved.</span></div></div>
        <div className="attention-list">{[...outOfStock, ...lowStock].slice(0, 3).map((item) => <div className="attention-row" key={item.id}><MedicineProductImage medicineId={item.id} name={item.name} imageUrl={item.image_url} imageAvailable={item.image_available} variant="compact" /><div className="attention-medicine"><strong>{item.name}</strong><span>{item.brand} · {item.company}</span></div><span className={`stock-badge ${item.stock === 0 ? 'stock-zero' : 'stock-low'}`}>{item.stock === 0 ? 'Out of stock' : `${item.stock} left`}</span></div>)}</div>
        <button className="restock-button" onClick={() => setActive('Out of stock')}>Review stock list <Icon name="arrow" size={15} /></button>
      </section>
    </div>
    {isStaff ? <div className="lower-grid">
      <section className="panel best-panel staff-lookup-card"><div className="panel-heading"><div><span className="panel-kicker">STOCK LOOKUP</span><h2>Find a medicine</h2></div><span className="stat-icon icon-mint"><Icon name="search" size={17} /></span></div><p>Search the store inventory to check current stock and the listed customer price.</p><button className="secondary-button" onClick={() => setActive('Inventory')}>Search medicine stock <Icon name="arrow" size={14} /></button></section>
    </div> : <div className="lower-grid">
      <section className="panel best-panel"><div className="panel-heading"><div><span className="panel-kicker">YOUR INVENTORY</span><h2>Top sellers</h2></div><button className="more-button" onClick={() => setActive('Inventory')}>Inventory <Icon name="arrow" size={14} /></button></div>{medicines.slice().sort((a, b) => b.sales - a.sales).slice(0, 3).map((item, index) => <div className="best-row" key={item.id}><span className="rank-number">0{index + 1}</span><MedicineProductImage medicineId={item.id} name={item.name} imageUrl={item.image_url} imageAvailable={item.image_available} variant="compact" /><div className="best-name"><strong>{item.name}</strong><span>{item.brand} · {item.category}</span></div><div className="best-sales"><strong>{item.sales}</strong><span>units sold</span></div><span className="mini-trend">↗</span></div>)}{!medicines.length && <div className="empty-state"><strong>No inventory yet</strong><p>Add medicines to start tracking stock.</p></div>}</section>
      <section className="insight-card"><div className="insight-glow"></div><span className="insight-label"><Icon name="spark" size={14} /> STORE INSIGHTS</span><h2>{bestMedicine ? <>A small insight,<br /><em>from your data.</em></> : <>Start with<br /><em>your store data.</em></>}</h2><p>{bestMedicine ? `${bestMedicine.name} is currently your top seller with ${bestMedicine.sales} units sold.` : 'Add inventory and record sales to see useful operational summaries here.'}</p><button className="insight-link" onClick={() => setActive('AI insights')}>Explore your insights <Icon name="arrow" size={15} /></button><div className="insight-decoration">✳</div></section>
    </div>}
    <div className="overview-footnote"><span><i className="live-dot"></i> Your workspace is up to date</span><span>Figures are calculated from your saved records.</span></div>
  </>
}

function StatCard({ label, value, change, caption, icon, tone, onClick, selected }) {
  const Card = onClick ? 'button' : 'div'
  return <Card className={`stat-card ${onClick ? 'stat-card-button' : ''} ${selected ? 'stat-card-selected' : ''}`} onClick={onClick} type={onClick ? 'button' : undefined} aria-label={onClick ? `${label}: ${value}. ${caption}` : undefined} aria-pressed={selected === undefined ? undefined : selected}><div className="stat-top"><span>{label}</span><span className={`stat-icon icon-${tone}`}><Icon name={icon} size={17} /></span></div><div className="stat-value">{value}</div><div className="stat-bottom"><span className="stat-change">{change}</span><span>{caption}</span></div></Card>
}

function MedicineThumb({ tone = 'mint', icon = 'pill' }) {
  return <span className={`medicine-thumb thumb-${tone}`}><Icon name={icon} size={17} /></span>
}

function MedicinePhotoUpload({ medicine, onUpload, onRemove }) {
  const inputId = useId()
  return <div className="medicine-photo-controls">
    <label className="medicine-photo-upload" htmlFor={inputId}>
      {medicine.image_available ? 'Replace pack photo' : 'Add pack photo'}
      <input
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          if (file) void onUpload(medicine.id, file)
          event.currentTarget.value = ''
        }}
      />
    </label>
    {medicine.image_available && <button className="medicine-photo-remove" type="button" onClick={() => void onRemove(medicine.id)}>Remove photo</button>}
  </div>
}

function StaffSales({ medicines, canViewInventory, onRecord, onSearchInventory, onViewOutOfStock }) {
  const availableCount = medicines.filter((medicine) => medicine.stock > 0 && !medicine.prescription_required).length
  const outOfStockCount = medicines.filter((medicine) => medicine.stock === 0).length
  return <>
    <PageHeading eyebrow="SALES ENTRY" title="Record a sale." description="Search current stock and record the sale in progress. Past bills, purchase costs, and customer details are restricted to the store owner." action={<button className="primary-button" onClick={onRecord} disabled={!availableCount}><Icon name="plus" size={16} /> New sale</button>} />
    <div className="stats-grid" data-tour-target="Sales">
      <StatCard label={canViewInventory ? 'Available medicines' : 'Sellable medicines'} value={availableCount.toLocaleString('en-IN')} change="Currently in stock" caption={canViewInventory ? 'select to search inventory' : 'select to start a sale'} icon="box" tone="mint" onClick={canViewInventory ? onSearchInventory : onRecord} />
      {canViewInventory && <StatCard label="Out of stock" value={outOfStockCount.toLocaleString('en-IN')} change="Not available to sell" caption="select to review stock" icon="alert" tone="peach" onClick={onViewOutOfStock} />}
    </div>
    <section className="panel staff-sales-note"><strong>Transaction history is owner-only.</strong><p>After saving, this page will not show past bill amounts or customer information. The store owner can review historical records.</p></section>
  </>
}

function Inventory({ medicines, query, setQuery, onSearch, category, setCategory, sort, setSort, isOut, isDemoMode, onAdd, onDelete, onTogglePublic, onUploadImage, onRemoveImage, onEditLabelInformation, canManageInventory, canManagePublic }) {
  const categories = ['All categories', 'Pain relief', 'Antibiotic', 'Vitamin', 'Allergy', 'Diabetes', 'Other']
  const categoryOptions = categories.map((value) => {
    const count = value === 'All categories'
      ? medicines.length
      : medicines.filter((item) => item.category === value).length
    return { value, label: value, description: `${count} ${count === 1 ? 'medicine' : 'medicines'} shown` }
  })
  const mostAtRiskCategory = categories.slice(1)
    .map((value) => ({
      value,
      count: medicines.filter((item) => item.category === value && item.stock <= 20).length,
    }))
    .filter((item) => item.count > 0)
    .sort((left, right) => right.count - left.count)[0]
  const categorySuggestion = mostAtRiskCategory && {
    value: mostAtRiskCategory.value,
    label: `Review ${mostAtRiskCategory.value}`,
    description: `${mostAtRiskCategory.count} ${mostAtRiskCategory.count === 1 ? 'medicine' : 'medicines'} at 20 units or less`,
  }
  const sortOptions = [
    ...(canManageInventory ? [{ value: 'sales', label: 'Best selling', description: 'Highest recorded sales first' }] : []),
    { value: 'name', label: 'Name A–Z', description: 'Sort alphabetically by medicine name' },
    { value: 'stock', label: 'Lowest stock', description: 'Show the fewest units first' },
  ]
  return <>
    <PageHeading eyebrow={isOut ? 'INVENTORY · RESTOCKING' : 'YOUR SHELVES, AT A GLANCE'} title={isOut ? 'Out of stock' : 'Medicine inventory'} description={isOut ? 'A list of essentials that could use a restock.' : canManageInventory ? 'Search and manage your medicine catalog, quantities, listed prices, and product photos.' : 'Search medicines and check current stock and listed customer prices.'} action={canManageInventory && <button className="primary-button" onClick={onAdd}><Icon name="plus" size={16} /> Add medicine</button>} />
    <div className="inventory-summary"><div><span className="inventory-summary-icon"><Icon name="box" size={18} /></span><strong>{medicines.length}</strong><span>{isOut ? 'medicines to restock' : 'medicines shown'}</span></div><span className="summary-separator"></span><div><span className="inventory-summary-icon summary-attention"><Icon name="alert" size={18} /></span><strong>{medicines.filter((item) => item.stock <= 20).length}</strong><span>need attention</span></div><span className="inventory-updated"><i className="live-dot"></i> Updated just now</span></div>
    <section className="panel inventory-panel">
      <div className="inventory-toolbar" data-tour-target={isOut ? 'Out of stock' : 'Inventory'}>
        <form className="search-field inventory-search" onSubmit={(event) => { event.preventDefault(); onSearch() }}>
          <span className="inventory-search-input"><Icon name="search" size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search store medicines" /></span>
          <button type="submit" className="search-submit-button">Search</button>
        </form>
        <div className="toolbar-filters">
          <div className="filter-control"><Icon name="filter" size={16} /><FilterSelect label="Filter medicines by category" value={category} options={categoryOptions} onChange={setCategory} suggestion={categorySuggestion} /></div>
          <div className="sort-control"><span>Sort by</span><FilterSelect label="Sort medicines" value={canManageInventory ? sort : sort === 'stock' ? 'stock' : 'name'} options={sortOptions} onChange={setSort} suggestion={{ value: 'stock', label: 'Review lowest stock', description: 'Prioritize medicines with fewer units' }} /></div>
        </div>
      </div>
      {canManagePublic && <p className="medicine-photo-policy-note">Only upload a clear photo of the exact product packaging that you own or are licensed to use. Photos on listed products are publicly visible; do not include customer details or prescription labels.</p>}
      <div className="table-scroll"><table className="data-table"><thead><tr><th>MEDICINE</th><th>COMPANY / BRAND</th><th>CATEGORY</th><th>IN STOCK</th><th>UNIT PRICE</th>{canManageInventory && <th>SALES</th>}<th>EXPIRY</th><th>MEDICINE INFORMATION</th>{canManagePublic && <th>PUBLIC LISTING</th>}{canManageInventory && <th></th>}</tr></thead><tbody>{medicines.map((item) => <tr key={item.id}><td><div className="medicine-cell"><MedicineProductImage medicineId={item.id} name={item.name} imageUrl={item.image_url} imageAvailable={item.image_available} variant="compact" /><div className="medicine-cell-copy"><strong>{item.name}</strong><span>{item.generic}</span>{canManagePublic && (item.public_listed ? <MedicinePhotoUpload medicine={item} onUpload={onUploadImage} onRemove={onRemoveImage} /> : <small className="product-photo-hint">List this medicine to add a public pack photo.</small>)}</div></div></td><td><div className="company-cell"><strong>{item.company}</strong><span>{item.brand}</span></div></td><td><span className="category-chip">{item.category}</span></td><td><span className={`stock-value ${item.stock === 0 ? 'stock-text-zero' : item.stock <= 20 ? 'stock-text-low' : ''}`}><i></i>{item.stock === 0 ? 'Out of stock' : `${item.stock} units`}</span></td><td className="price-cell">{money(item.price)}</td>{canManageInventory && <td><span className="sales-count">{item.sales} <small>units</small></span></td>}<td className="expiry-cell">{item.expiry}</td><td className="medicine-info-cell"><div className="medicine-info-actions"><MedicineLabelInformation information={item.label_information} medicineName={item.name} />{canManageInventory && <button className="text-button" type="button" onClick={() => onEditLabelInformation(item)}>{isDemoMode ? 'Preview info workflow' : item.label_information ? 'Review / edit' : 'Add verified info'}</button>}</div></td>{canManagePublic && <td><label className="public-listing-control"><input type="checkbox" checked={Boolean(item.public_listed)} onChange={(event) => onTogglePublic(item.id, event.target.checked)} aria-label={`${item.public_listed ? 'Unlist' : 'List'} ${item.name} ${item.public_listed ? 'from' : 'in'} public store`} />{item.public_listed ? 'Listed' : 'List'}</label></td>}{canManageInventory && <td><button className="row-delete" title="Remove medicine" aria-label={`Remove ${item.name}`} onClick={() => onDelete(item.id)}><Icon name="close" size={16} /></button></td>}</tr>)}</tbody></table>
      {medicines.length === 0 && <div className="empty-state"><span className="empty-icon"><Icon name="search" size={22} /></span><strong>No medicines found</strong><p>Try changing your search or category filter.</p></div>}</div>
      <div className="table-footer"><span>Showing <strong>{medicines.length}</strong> medicines</span><span>{canManageInventory ? 'Sales ranked by units sold' : 'Select a medicine to record its current sale'}</span></div>
    </section>
    <div className="footnote-card"><span className="footnote-icon"><Icon name="spark" size={17} /></span><p><strong>A note on keeping things fresh</strong><br />Review stock and expiry dates regularly to help your customers find what they need.</p></div>
  </>
}

function MedicineLabelInformationDialog({ medicine, isDemoMode, onClose, onSave }) {
  const information = medicine.label_information || {}
  const searchQuery = `${medicine.name} ${medicine.brand || ''} ${medicine.company || ''} official manufacturer package insert`.trim()
  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`

  function submit(event) {
    event.preventDefault()
    if (isDemoMode) return
    const data = new FormData(event.currentTarget)
    void onSave(medicine, {
      uses: data.get('uses').toString().trim(),
      precautions: data.get('precautions').toString().trim(),
      side_effects: data.get('side_effects').toString().trim(),
      source_title: data.get('source_title').toString().trim(),
      source_url: data.get('source_url').toString().trim(),
      reviewer_name: data.get('reviewer_name').toString().trim(),
      pharmacist_review_confirmed: data.get('pharmacist_review_confirmed') === 'on',
    })
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <form className="medicine-modal label-information-editor" onSubmit={submit}>
      <div className="modal-heading"><div><span className="section-eyebrow">MANUFACTURER LABEL</span><h2>{medicine.name}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
      <p className="detail-note">Find the official manufacturer package insert, verify the exact product and source, then summarize only its uses, precautions, and possible side effects. Do not enter dose, duration, or treatment instructions; this form does not fetch or generate medical content.</p>
      {isDemoMode
        ? <p className="demo-label-info-warning" role="note">This workspace contains synthetic medicines. Do not add or publish medical information for demo records.</p>
        : <a className="secondary-button label-search-link" href={searchUrl} target="_blank" rel="noopener noreferrer">Search web for package insert <Icon name="arrow" size={14} /></a>}
      <label>Uses stated in the label<textarea name="uses" required maxLength="3000" defaultValue={information.uses || ''} /></label>
      <label>Precautions<textarea name="precautions" required maxLength="3000" defaultValue={information.precautions || ''} /></label>
      <label>Possible side effects<textarea name="side_effects" required maxLength="3000" defaultValue={information.side_effects || ''} /></label>
      <label>Manufacturer insert title<input name="source_title" required maxLength="200" defaultValue={information.source_title || ''} /></label>
      <label>Official manufacturer insert URL<input name="source_url" type="url" pattern="https://.*" required maxLength="2048" placeholder="https://manufacturer.example/leaflet.pdf" defaultValue={information.source_url || ''} /></label>
      <label>Responsible pharmacist name<input name="reviewer_name" required maxLength="120" defaultValue={information.reviewer_name || ''} /></label>
      <label className="privacy-consent"><input name="pharmacist_review_confirmed" type="checkbox" required /><span>I am the responsible pharmacist and have verified this summary against the official manufacturer insert for this exact product. The app does not verify my credentials.</span></label>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={isDemoMode}>Save reviewed information</button></div>
    </form>
  </div>
}

function Transactions({ kind, records = [], onRecord }) {
  const isSales = kind === 'Sales'
  const recordsPanelRef = useRef(null)
  const focusRecords = () => recordsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const recordedAmount = records.reduce((sum, record) => sum + Number(record.amount || 0), 0)
  const recordedUnits = records.reduce((sum, record) => sum + Number(record.quantity || 0), 0)
  return <>
    <PageHeading eyebrow={isSales ? 'THE MOMENTS THAT MATTER' : 'KEEPING YOUR SHELVES READY'} title={isSales ? 'Sales, thoughtfully tracked.' : 'Purchases & suppliers.'} description={isSales ? 'A clear picture of what your customers are taking home.' : 'Stay on top of incoming stock and supplier orders.'} action={<button className="primary-button" onClick={onRecord}><Icon name="plus" size={16} /> {isSales ? 'Record a sale' : 'Record a received purchase'}</button>} />
    <div className="stats-grid transaction-stats"><StatCard label={isSales ? 'Recorded sales' : 'Recorded purchases'} value={money(recordedAmount)} change={`${records.length} saved records`} caption={`${recordedUnits} units · select to review`} icon={isSales ? 'trend' : 'cart'} tone="mint" onClick={focusRecords} /><StatCard label={isSales ? 'Recorded bills' : 'Purchase records'} value={String(records.length).padStart(2, '0')} change="Saved to your store" caption={`${isSales ? 'customer sales' : 'received purchases'} · select to review`} icon="bookmark" tone="blue" onClick={focusRecords} /><StatCard label={isSales ? 'Average recorded bill' : 'Units purchased'} value={isSales ? money(records.length ? Math.round(recordedAmount / records.length) : 0) : recordedUnits.toLocaleString('en-IN')} change={isSales ? 'Per recorded sale' : 'Across saved records'} caption={`${isSales ? 'based on saved sales' : 'items received'} · select to review`} icon="box" tone="lavender" onClick={focusRecords} /><StatCard label="Saved records" value={records.length.toLocaleString('en-IN')} change="Private store data" caption="select to review this account" icon="users" tone="peach" onClick={focusRecords} /></div>
    <section ref={recordsPanelRef} className="panel transaction-panel"><div className="panel-heading" data-tour-target={kind}><div><span className="panel-kicker">A LITTLE HISTORY</span><h2>{isSales ? 'Recent sales' : 'Recent purchases'}</h2></div><span className="channel-tag">{records.length} saved</span></div>
      {records.length ? <table className="data-table"><thead><tr><th>{isSales ? 'BILL / CUSTOMER' : 'ORDER / SUPPLIER'}</th><th>ITEMS</th><th>DATE & TIME</th><th>PAYMENT</th><th>AMOUNT</th><th>STATUS</th></tr></thead><tbody>{records.map((record) => <tr key={record.id}><td><div className="company-cell"><strong>{record.reference}</strong><span>{isSales ? record.customer || 'Walk-in customer' : record.company}</span></div></td><td>{record.quantity} × {record.medicine}</td><td className="expiry-cell">{record.date}</td><td><span className="category-chip">{record.payment}</span></td><td className="price-cell">{money(record.amount)}</td><td><span className="status-pill status-done">{record.status}</span></td></tr>)}</tbody></table> : <div className="empty-state"><span className="empty-icon"><Icon name={isSales ? 'receipt' : 'cart'} size={22} /></span><strong>No saved records yet</strong><p>Records you enter for this store will appear here.</p></div>}
    </section>
    <div className="footnote-card"><span className="footnote-icon"><Icon name="spark" size={17} /></span><p><strong>{isSales ? 'Every visit is a relationship.' : 'A little planning goes a long way.'}</strong><br />{isSales ? 'Saved sales update stock and units sold. Only enter customer details that are necessary for your store.' : 'Received purchases update on-hand stock and are saved to your store account.'}</p></div>
  </>
}

function Bills({ sales, purchases, onPrintBill, onRecordSale, onRecordPurchase }) {
  const [view, setView] = useState('sales')
  const isSales = view === 'sales'
  const records = (isSales ? sales : purchases).slice().sort((a, b) => Date.parse(b.createdAt || b.date) - Date.parse(a.createdAt || a.date))
  const salesTotal = sales.reduce((sum, record) => sum + Number(record.amount || 0), 0)
  const purchasesTotal = purchases.reduce((sum, record) => sum + Number(record.amount || 0), 0)
  const recordAction = isSales ? onRecordSale : onRecordPurchase

  return <>
    <PageHeading eyebrow="YOUR STORE'S FINANCIAL RECORDS" title="Bills & transaction history." description="Print a customer-ready receipt or review sales and received purchases saved to your store account." action={<button className="primary-button" onClick={recordAction}><Icon name="plus" size={16} /> {isSales ? 'Record a sale' : 'Record a purchase'}</button>} />
    <div className="stats-grid bills-stats">
      <StatCard label="Sales bills" value={sales.length.toLocaleString('en-IN')} change="Saved customer sales" caption={`${money(salesTotal)} · select to view`} icon="receipt" tone="mint" onClick={() => setView('sales')} />
      <StatCard label="Purchase records" value={purchases.length.toLocaleString('en-IN')} change="Received stock entries" caption={`${money(purchasesTotal)} · select to view`} icon="cart" tone="blue" onClick={() => setView('purchases')} />
      <StatCard label="Sales total" value={money(salesTotal)} change="Across saved bills" caption={`${sales.reduce((sum, record) => sum + Number(record.quantity || 0), 0).toLocaleString('en-IN')} units sold · select to view`} icon="trend" tone="lavender" onClick={() => setView('sales')} />
      <StatCard label="Purchases total" value={money(purchasesTotal)} change="Across saved purchases" caption={`${purchases.reduce((sum, record) => sum + Number(record.quantity || 0), 0).toLocaleString('en-IN')} units received · select to view`} icon="box" tone="peach" onClick={() => setView('purchases')} />
    </div>
    <section className="panel transaction-panel bills-panel">
      <div className="panel-heading bills-heading" data-tour-target="Bills">
        <div><span className="panel-kicker">SAVED ON THIS DEVICE</span><h2>{isSales ? 'Customer sales bills' : 'Purchase history'}</h2></div>
        <div className="bill-tabs" role="tablist" aria-label="Bill history type">
          <button type="button" role="tab" aria-selected={isSales} className={isSales ? 'active' : ''} onClick={() => setView('sales')}>Sales bills <span>{sales.length}</span></button>
          <button type="button" role="tab" aria-selected={!isSales} className={!isSales ? 'active' : ''} onClick={() => setView('purchases')}>Purchases <span>{purchases.length}</span></button>
        </div>
      </div>
      {records.length ? <div className="bill-table-wrap"><table className="data-table bill-table"><thead><tr><th>{isSales ? 'BILL / CUSTOMER' : 'PURCHASE / SUPPLIER'}</th><th>MEDICINE</th><th>QTY</th><th>{isSales ? 'UNIT PRICE' : 'UNIT COST'}</th><th>DATE & TIME</th><th>AMOUNT</th>{isSales && <th></th>}</tr></thead><tbody>
        {records.map((record) => <tr key={record.id}><td><div className="company-cell"><strong>{record.reference}</strong><span>{isSales ? (record.customer || 'Walk-in customer') : record.company}</span></div></td><td>{record.medicine}</td><td>{record.quantity}</td><td>{money(record.unitPrice)}</td><td className="expiry-cell">{record.date}</td><td className="price-cell">{money(record.amount)}</td>{isSales && <td><button type="button" className="text-button print-button" onClick={() => onPrintBill(record)}><Icon name="print" size={14} /> Print</button></td>}</tr>)}
      </tbody></table></div> : <div className="empty-state bills-empty"><span className="empty-state-icon"><Icon name={isSales ? 'receipt' : 'cart'} size={21} /></span><strong>No {isSales ? 'sales bills' : 'purchase records'} yet</strong><p>{isSales ? 'Record a sale to create a customer bill you can print or save as PDF.' : 'Record a received purchase to start building your purchase history.'}</p><button className="secondary-button" onClick={recordAction}><Icon name="plus" size={14} /> {isSales ? 'Record a sale' : 'Record a purchase'}</button></div>}
    </section>
    <div className="footnote-card"><span className="footnote-icon"><Icon name="receipt" size={17} /></span><p><strong>Clear records, ready when you need them.</strong><br />Sales bills and purchase history are saved to your account. Use Print on a sales bill to print it or choose Save as PDF in your browser's print dialog.</p></div>
  </>
}

function PrintableBill({ record }) {
  return <article className="print-bill">
    <header className="print-bill-header"><Brand /><span>SALES RECEIPT</span></header>
    <div className="print-bill-store"><h1>Venkateswara Medical Store</h1><p>Thank you for choosing us for your care.</p></div>
    <div className="print-bill-meta"><div><span>Bill number</span><strong>{record.reference}</strong></div><div><span>Date & time</span><strong>{record.date}</strong></div><div><span>Customer</span><strong>{record.customer || 'Walk-in customer'}</strong></div>{record.phone && <div><span>Phone</span><strong>{record.phone}</strong></div>}</div>
    <table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody><tr><td>{record.medicine}</td><td>{record.quantity}</td><td>{money(record.unitPrice)}</td><td>{money(record.amount)}</td></tr></tbody></table>
    <div className="print-bill-total"><span>Total</span><strong>{money(record.amount)}</strong></div>
    <footer>Payment: {record.payment || 'Not specified'}<br />Please retain this receipt for your records.</footer>
  </article>
}

function Orders({ orders, onConnect, onSelectOrder }) {
  const ordersPanelRef = useRef(null)
  const openOrders = () => {
    if (orders.length) ordersPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else onConnect()
  }
  return <>
    <PageHeading eyebrow="FROM YOUR ONLINE CHANNELS" title="Online orders." description="Review order data only after an authorized provider integration is connected." action={<button className="secondary-button" onClick={onConnect}><Icon name="link" size={16} /> Connections</button>} />
    <div className="stats-grid"><StatCard label="Orders received" value={String(orders.length).padStart(2, '0')} change="Provider feed only" caption={orders.length ? 'select to review orders' : 'select to connect a provider'} icon="globe" tone="mint" onClick={openOrders} /><StatCard label="Ready to pack" value={String(orders.filter((order) => order.status.toLowerCase().includes('pack')).length).padStart(2, '0')} change="From connected channels" caption={orders.length ? 'select to review orders' : 'select to connect a provider'} icon="box" tone="blue" onClick={openOrders} /><StatCard label="In progress" value={String(orders.filter((order) => !order.status.toLowerCase().includes('pack')).length).padStart(2, '0')} change="From connected channels" caption={orders.length ? 'select to review orders' : 'select to connect a provider'} icon="trend" tone="lavender" onClick={openOrders} /><StatCard label="Order value" value={money(orders.reduce((sum, order) => sum + Number(order.amountValue || 0), 0))} change="Received orders" caption={orders.length ? 'select to review orders' : 'select to connect a provider'} icon="cart" tone="peach" onClick={openOrders} /></div>
    <section ref={ordersPanelRef} className="panel transaction-panel"><div className="panel-heading" data-tour-target="Online orders"><div><span className="panel-kicker">CONNECTED PROVIDER DATA</span><h2>Recent online orders</h2></div><span className="channel-tag">No channel connected</span></div>{orders.length ? <table className="data-table"><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>ITEMS</th><th>PLACED</th><th>AMOUNT</th><th>STATUS</th><th></th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td><strong>{order.id}</strong></td><td>{order.customer}</td><td>{order.items}</td><td className="expiry-cell">{order.time}</td><td className="price-cell">{order.amount}</td><td><span className="status-pill status-pending">{order.status}</span></td><td><button className="text-button" onClick={() => onSelectOrder(order)}>View <Icon name="arrow" size={13} /></button></td></tr>)}</tbody></table> : <div className="empty-state"><span className="empty-icon"><Icon name="globe" size={22} /></span><strong>No online orders</strong><p>Orders will appear here only after a secure provider integration is configured.</p></div>}</section>
    <div className="integration-note"><Icon name="alert" size={18} /><div><strong>External orders are not connected.</strong><p>This workspace does not yet receive online orders. Do not rely on this page as a live provider feed.</p></div></div>
  </>
}

function getLocalDateKey(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function CalendarPage({ offset, setOffset, orders, sales, purchases, onOpenPage }) {
  const [selectedDate, setSelectedDate] = useState(getLocalDateKey(new Date()))
  const now = new Date()
  const monthDate = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const monthStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1)
  const gridStart = new Date(monthStart)
  gridStart.setDate(gridStart.getDate() - gridStart.getDay())
  const dates = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart)
    date.setDate(gridStart.getDate() + index)
    return date
  })
  const events = [
    ...orders.map((order) => ({ id: order.id, kind: 'order', title: `Order ${order.id}`, detail: `${order.customer} · ${order.amount}`, page: 'Online orders', at: order.createdAt })),
    ...sales.map((sale) => ({ id: `sale-${sale.id}`, kind: 'sale', title: `Sale · ${sale.medicine}`, detail: `${sale.quantity} units · ${money(sale.amount)}`, page: 'Sales', at: sale.createdAt || sale.date })),
    ...purchases.map((purchase) => ({ id: `purchase-${purchase.id}`, kind: 'purchase', title: `Purchase · ${purchase.medicine}`, detail: `${purchase.quantity} units from ${purchase.company}`, page: 'Purchases', at: purchase.createdAt || purchase.date })),
  ]
  const eventDates = new Set(events.map((event) => getLocalDateKey(event.at)).filter(Boolean))
  const selectedEvents = events.filter((event) => getLocalDateKey(event.at) === selectedDate)
  const selected = new Date(`${selectedDate}T12:00:00`)
  return <>
    <PageHeading eyebrow="YOUR STORE, DAY BY DAY" title="The calendar." description="Browse saved transactions and orders received from connected providers." action={<button className="secondary-button" onClick={() => onOpenPage('Notifications')}><Icon name="inbox" size={15} /> View notifications</button>} />
    <section className="panel calendar-panel">
      <div className="calendar-toolbar" data-tour-target="Calendar"><button className="icon-button" aria-label="Previous month" onClick={() => setOffset(offset - 1)}>‹</button><div><span className="panel-kicker">MONTH VIEW</span><h2>{monthDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2></div><div className="calendar-toolbar-actions"><button className="secondary-button calendar-today" onClick={() => setOffset(0)}>Today</button><button className="icon-button" aria-label="Next month" onClick={() => setOffset(offset + 1)}>›</button></div></div>
      <div className="calendar-grid">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div className="calendar-weekday" key={day}>{day}</div>)}{dates.map((date) => {
        const key = getLocalDateKey(date)
        const currentMonth = date.getMonth() === monthDate.getMonth()
        return <button key={key} className={`calendar-day ${currentMonth ? '' : 'outside-month'} ${selectedDate === key ? 'selected-day' : ''} ${key === getLocalDateKey(now) ? 'today-day' : ''}`} onClick={() => { setSelectedDate(key); if (!currentMonth) setOffset(offset + (date.getFullYear() - monthDate.getFullYear()) * 12 + date.getMonth() - monthDate.getMonth()) }}><span>{date.getDate()}</span>{eventDates.has(key) && <i className="calendar-event-dot"></i>}</button>
      })}</div>
      <div className="calendar-legend"><span><i className="event-dot event-order"></i> Orders</span><span><i className="event-dot event-sale"></i> Sales</span><span><i className="event-dot event-purchase"></i> Purchases</span></div>
    </section>
    <section className="panel calendar-events"><div className="panel-heading"><div><span className="panel-kicker">SELECTED DAY</span><h2>{Number.isNaN(selected.getTime()) ? selectedDate : selected.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2></div><span className="channel-tag">{selectedEvents.length} {selectedEvents.length === 1 ? 'event' : 'events'}</span></div>
      {selectedEvents.length ? selectedEvents.map((event) => <button className="calendar-event-row" key={event.id} onClick={() => onOpenPage(event.page)}><span className={`calendar-event-icon event-${event.kind}`}><Icon name={event.kind === 'order' ? 'globe' : event.kind === 'purchase' ? 'cart' : 'trend'} size={16} /></span><span className="calendar-event-copy"><strong>{event.title}</strong><span>{event.detail}</span></span><Icon name="arrow" size={15} /></button>) : <div className="calendar-empty"><span className="empty-icon"><Icon name="calendar" size={20} /></span><strong>A clear day.</strong><p>Recorded sales, purchases, and connected provider orders appear here by date.</p></div>}
    </section>
  </>
}

function notificationIcon(kind) {
  if (kind === 'order') return 'globe'
  if (kind === 'purchase') return 'cart'
  if (kind === 'sale') return 'trend'
  return 'alert'
}

function NotificationPopover({ notifications, onOpen, onViewAll, onMarkAllRead }) {
  const unreadCount = notifications.filter((item) => !item.read).length
  return <section className="notification-popover"><div className="notification-popover-heading"><div><strong>Notifications</strong><span>{unreadCount ? `${unreadCount} unread` : 'All caught up'}</span></div><button onClick={onMarkAllRead} disabled={!unreadCount}>Mark all read</button></div>{notifications.slice(0, 5).map((notification) => <button key={notification.id} className={`notification-item ${notification.read ? '' : 'unread'}`} onClick={() => onOpen(notification)}><span className={`notification-icon notification-${notification.kind}`}><Icon name={notificationIcon(notification.kind)} size={16} /></span><span className="notification-copy"><strong>{notification.title}</strong><span>{notification.detail}</span><small>{notification.time || (notification.createdAt ? new Date(notification.createdAt).toLocaleString('en-IN') : 'Recent')}</small></span>{!notification.read && <i className="unread-dot"></i>}</button>)}{notifications.length === 0 && <div className="notification-empty">No notifications just yet.</div>}<button className="notification-view-all" onClick={onViewAll}>View all notifications <Icon name="arrow" size={14} /></button></section>
}

function NotificationsPage({ notifications, onOpen, onMarkAllRead }) {
  const unreadCount = notifications.filter((item) => !item.read).length
  return <>
    <PageHeading eyebrow="A LITTLE HEADS-UP" title="Notifications." description="A single place for order, stock, sale, and purchase updates recorded in this workspace." action={<button className="secondary-button" onClick={onMarkAllRead} disabled={!unreadCount}><Icon name="check" size={15} /> Mark all read</button>} />
    <div className="notification-summary" data-tour-target="Notifications"><span className="notification-summary-icon"><Icon name="inbox" size={18} /></span><strong>{unreadCount}</strong><span>unread updates</span><span className="notification-summary-note">Saved to your store</span></div>
    <section className="panel notifications-list"><div className="panel-heading"><div><span className="panel-kicker">LATEST UPDATES</span><h2>Store activity</h2></div><span className="channel-tag">Store notifications</span></div>{notifications.length ? notifications.map((notification) => <button className={`notification-row ${notification.read ? '' : 'unread'}`} key={notification.id} onClick={() => onOpen(notification)}><span className={`notification-icon notification-${notification.kind}`}><Icon name={notificationIcon(notification.kind)} size={17} /></span><span className="notification-copy"><strong>{notification.title}</strong><span>{notification.detail}</span><small>{notification.time || (notification.createdAt ? new Date(notification.createdAt).toLocaleString('en-IN') : 'Recent')}</small></span>{!notification.read && <span className="notification-new">New</span>}<Icon name="arrow" size={15} /></button>) : <div className="calendar-empty"><span className="empty-icon"><Icon name="inbox" size={20} /></span><strong>All caught up.</strong><p>New recorded sales, purchases, stock alerts, or connected provider orders appear here.</p></div>}</section>
  </>
}

function TourDialog({ step, steps, onMove, onClose }) {
  const current = steps[step]
  const [position, setPosition] = useState(null)
  useEffect(() => {
    const target = document.querySelector(`[data-tour-target="${current.page}"]`)
    if (!target) {
      setPosition(null)
      return undefined
    }

    target.classList.add('tour-target-highlight')
    const targetRect = target.getBoundingClientRect()
    const dialog = document.querySelector('.tour-dialog')
    const dialogHeight = dialog?.getBoundingClientRect().height || 0
    const noRoomAroundTarget = targetRect.bottom + dialogHeight + 24 > window.innerHeight
      && targetRect.top - dialogHeight < 70
    if (window.innerWidth <= 700 || targetRect.top < 82 || targetRect.bottom > window.innerHeight - 36 || noRoomAroundTarget) {
      target.scrollIntoView({ behavior: 'smooth', block: window.innerWidth <= 700 ? 'start' : 'center' })
    }
    let frame
    const updatePosition = () => {
      const dialog = document.querySelector('.tour-dialog')
      if (!dialog) return
      const rect = target.getBoundingClientRect()
      const dialogRect = dialog.getBoundingClientRect()
      const margin = 12
      if (window.innerWidth <= 700) {
        const top = Math.max(margin, window.innerHeight - dialogRect.height - margin)
        const left = Math.max(margin, (window.innerWidth - dialogRect.width) / 2)
        setPosition({ top, left })
        return
      }
      const maxTop = Math.max(margin, window.innerHeight - dialogRect.height - margin)
      const below = rect.bottom + margin
      const above = rect.top - dialogRect.height - margin
      const top = below + dialogRect.height <= window.innerHeight - margin
        ? below
        : above >= margin
          ? above
          : Math.min(maxTop, Math.max(margin, below))
      const left = Math.max(margin, Math.min(window.innerWidth - dialogRect.width - margin, rect.left + rect.width / 2 - dialogRect.width / 2))
      setPosition({ top, left })
    }
    const timer = window.setTimeout(() => {
      updatePosition()
      frame = window.requestAnimationFrame(updatePosition)
    }, 250)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.clearTimeout(timer)
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      target.classList.remove('tour-target-highlight')
    }
  }, [current.page, step])

  return <div className="tour-backdrop"><section className="tour-dialog" style={position ? { top: position.top, left: position.left, transform: 'none' } : undefined} role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-description"><div className="tour-feature-icon"><Icon name={current.icon} size={22} /></div><h2 id="tour-title">{current.page}</h2><p id="tour-description">{current.description}</p><div className="tour-actions"><button className="secondary-button" onClick={() => onMove(-1)} disabled={step === 0}><Icon name="arrowLeft" size={13} /> Back</button><button className="tour-skip" onClick={onClose}>Exit tour</button><button className="primary-button" onClick={() => onMove(1)} disabled={step === steps.length - 1}>Next section <Icon name="arrow" size={14} /></button></div></section></div>
}

function Customers({ sales, onStartNewSale }) {
  const [search, setSearch] = useState('')
  const [expandedCustomerKey, setExpandedCustomerKey] = useState('')
  const historyPanelRef = useRef(null)
  const customerSearchRef = useRef(null)
  const focusCustomerHistory = () => {
    historyPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    customerSearchRef.current?.focus({ preventScroll: true })
  }
  const groupedCustomers = Object.values(sales.reduce((groups, sale) => {
    const name = sale.customer?.trim() || ''
    const phone = sale.phone?.trim() || ''
    if (!name && !phone) return groups
    const key = (phone || name).toLowerCase()
    const customer = groups[key] || { key, name: name || 'Customer (name not provided)', phone, visits: 0, total: 0, lastVisit: sale.createdAt || sale.date, purchases: [] }
    customer.visits += 1
    customer.total += Number(sale.amount || 0)
    if (Date.parse(sale.createdAt || sale.date) > Date.parse(customer.lastVisit)) customer.lastVisit = sale.createdAt || sale.date
    customer.purchases.push({
      medicine: sale.medicine,
      quantity: sale.quantity,
      date: sale.createdAt || sale.date,
      reference: sale.reference,
    })
    groups[key] = customer
    return groups
  }, {})).sort((a, b) => Date.parse(b.lastVisit) - Date.parse(a.lastVisit))
  const matchingCustomers = groupedCustomers.filter((person) => `${person.name} ${person.phone}`.toLowerCase().includes(search.trim().toLowerCase()))
  const toggleCustomerHistory = (key) => setExpandedCustomerKey((current) => current === key ? '' : key)
  return <>
    <PageHeading eyebrow="CONSENTED CUSTOMER RECORDS" title="Customer purchase history." description="Search prior sale records for reference. History never recommends or automatically adds a medicine to a new sale." />
    <div className="stats-grid">
      <StatCard label="Saved customers" value={groupedCustomers.length.toLocaleString('en-IN')} change="From recorded sales" caption="with consented contact details" icon="users" tone="mint" onClick={focusCustomerHistory} />
      <StatCard label="Recorded visits" value={groupedCustomers.reduce((sum, customer) => sum + customer.visits, 0).toLocaleString('en-IN')} change="Saved sales" caption="with customer details" icon="trend" tone="blue" onClick={focusCustomerHistory} />
      <StatCard label="Customer sales total" value={money(groupedCustomers.reduce((sum, customer) => sum + customer.total, 0))} change="From saved transactions" caption="not a clinical record" icon="receipt" tone="peach" onClick={focusCustomerHistory} />
      <StatCard label="Data minimization" value="Recommended" change="Store only what is needed" caption="avoid health details" icon="alert" tone="lavender" onClick={focusCustomerHistory} />
    </div>
    <section ref={historyPanelRef} className="panel transaction-panel customer-history-panel">
      <div className="panel-heading" data-tour-target="Customer history">
        <div><span className="panel-kicker">OWNER-ONLY CUSTOMER DETAILS</span><h2>Search customers</h2></div>
        <label className="customer-search"><Icon name="search" size={15} /><input ref={customerSearchRef} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or phone number" aria-label="Search customer name or phone" /></label>
      </div>
      {groupedCustomers.length ? matchingCustomers.length
        ? <table className="data-table">
          <thead><tr><th>CUSTOMER · SELECT TO VIEW HISTORY</th><th>PHONE</th><th>LAST VISIT</th><th>VISITS</th><th>TOTAL PURCHASES</th></tr></thead>
          <tbody>{matchingCustomers.map((person, index) => <Fragment key={person.key}>
            <tr className="customer-history-record" onClick={() => toggleCustomerHistory(person.key)}>
              <td><button type="button" className="customer-history-toggle" aria-expanded={expandedCustomerKey === person.key}><span className={`customer-avatar avatar-${['mint', 'lavender', 'peach', 'blue'][index % 4]}`}>{person.name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</span><span><strong>{person.name}</strong><small>{expandedCustomerKey === person.key ? 'Hide purchase history' : 'View purchase history'}</small></span></button></td>
              <td>{person.phone || 'Not provided'}</td>
              <td className="expiry-cell">{new Date(person.lastVisit).toLocaleDateString('en-IN')}</td>
              <td>{person.visits}</td>
              <td className="price-cell">{money(person.total)}</td>
            </tr>
            {expandedCustomerKey === person.key && <tr className="customer-history-row"><td colSpan="5"><div className="customer-history-detail">
              <strong>Previous sale items · {person.purchases.length} records</strong>
              <p>Reference only. Confirm the exact medicine, strength, quantity, current need, and prescription eligibility with the customer and responsible pharmacist before every sale. Nothing is auto-selected or dispensed from this history.</p>
              <ul>{person.purchases.slice().sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).map((purchase, purchaseIndex) => <li key={`${purchase.reference || purchase.date}-${purchaseIndex}`}><span>{new Date(purchase.date).toLocaleDateString('en-IN')}</span><strong>{purchase.quantity} × {purchase.medicine}</strong><small>{purchase.reference}</small></li>)}</ul>
              <button type="button" className="secondary-button" onClick={onStartNewSale}>Start a new sale · recheck each item</button>
            </div></td></tr>}
          </Fragment>)}</tbody>
        </table>
        : <div className="empty-state"><strong>No matching customers</strong><p>Try a different name or phone number.</p></div>
        : <div className="empty-state"><span className="empty-icon"><Icon name="users" size={22} /></span><strong>No customer records</strong><p>Customer details appear here only when they explicitly agree to have them stored with a sale.</p></div>}
    </section>
    <div className="footnote-card"><span className="footnote-icon"><Icon name="alert" size={17} /></span><p><strong>Protect customer privacy.</strong><br />Only the store owner can view these records. Keep customer contact and sale history only for the configured retention period. Do not store diagnoses, prescriptions, dosage instructions, or clinical notes.</p></div>
  </>
}

function PrivacyPage({ storeName, privacySettings, auditEvents, privacyRequests, onSaveSettings, onEraseCustomer, onExportStore, onExportCustomer }) {
  const [requestBusy, setRequestBusy] = useState(false)

  async function submitCustomerAction(event, action) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const request = {
      name: String(values.get('customer_name') || '').trim(),
      phone: String(values.get('customer_phone') || '').trim(),
      verificationMethod: String(values.get('verification_method') || ''),
      identityVerified: values.get('identity_verified') === 'on',
    }
    if (!request.name && !request.phone) {
      window.alert('Enter the customer name or phone used on the sale.')
      return
    }
    if (!request.identityVerified) return
    if (action === 'erase' && !window.confirm('This permanently removes the matched customer name and phone from sales. Transaction details remain. Continue?')) return
    setRequestBusy(true)
    const succeeded = await action(request)
    setRequestBusy(false)
    if (succeeded) form.reset()
  }

  return <>
    <PageHeading eyebrow="PRIVACY & DATA CONTROLS" title="Privacy, with a clear paper trail." description="Review your data, honor verified customer requests, and configure retention for this store." action={<button className="secondary-button" onClick={onExportStore}><Icon name="download" size={15} /> Export store data</button>} />
    <section className="privacy-notice panel">
      <div className="panel-heading"><div><span className="panel-kicker">CUSTOMER PRIVACY NOTICE · {customerPrivacyNoticeVersion}</span><h2>What this workspace stores</h2></div></div>
      <p><strong>{storeName || 'Your store'}</strong> uses the store dashboard to manage inventory and sales. If a customer explicitly agrees, their name and/or phone number may be stored with the medicine and sale record for transaction history and an owner-only previous-purchase reference on future visits. That history is not a recommendation and never approves or dispenses medicine. Customer contact data is optional; do not record diagnoses, prescriptions, dosage instructions, or clinical notes.</p>
      <p>Store data is held in the configured store database and is accessible according to the store owner and staff section grants. Staff receive only owner-granted inventory and/or current sales-entry access; customer details, transaction history, bills, purchases, reports, privacy tools, and team management remain owner-only. Data is not used for advertising by this app. The store operator must provide the customer with this notice, explain the purpose, and obtain an affirmative choice before entering contact information. The store operator is responsible for a valid privacy contact, lawful basis, notices, vendor contracts, and any local language/version requirements.</p>
      <p>Customer contact fields are scheduled for anonymization after the configured period without another recorded sale. De-identified transactions may remain until the configured transaction expiry; an unset expiry means they are retained until the operator changes the setting. Verified requests can remove customer contact fields while preserving transaction details. This notice is a product disclosure, not legal advice or a compliance certification.</p>
    </section>

    <section className="panel privacy-settings-panel">
      <div className="panel-heading"><div><span className="panel-kicker">RETENTION SETTINGS</span><h2>Choose how long records remain</h2></div></div>
      <form className="privacy-settings-form" onSubmit={onSaveSettings}>
        <div className="form-row">
          <label>Customer contact data (months inactive)<input name="customer_retention_months" type="number" min="1" max="120" required defaultValue={privacySettings.customer_retention_months} /><small>After this inactivity period, the monthly retention job strips name and phone from linked sale records.</small></label>
          <label>Transaction expiry (months)<input name="transaction_retention_months" type="number" min="1" max="1200" placeholder="No expiry configured" defaultValue={privacySettings.transaction_retention_months} /><small>When set, the monthly job deletes older sales and purchase rows. Confirm statutory/accounting duties first.</small></label>
        </div>
        <label>Privacy contact email<input name="privacy_contact_email" type="email" maxLength="254" defaultValue={privacySettings.privacy_contact_email} placeholder="privacy@your-store.example" /><small>Show a monitored address to customers for requests; verify it is real and staffed before launch.</small></label>
        <button className="primary-button" type="submit"><Icon name="check" size={15} /> Save privacy settings</button>
      </form>
      <p className="detail-note">Retention is not automatic until the scheduled database job is enabled and monitored in the deployment environment. Until then, run and verify the retention function manually on a controlled schedule.</p>
    </section>

    <div className="privacy-actions-grid">
      <section className="panel privacy-action-panel">
        <div className="panel-heading"><div><span className="panel-kicker">CUSTOMER ACCESS REQUEST</span><h2>Export a customer's sale records</h2></div></div>
        <p>Use this after verifying the request through your store's process. The export is downloaded to this device and its metadata is added to the audit log. If searching by name alone, matching may include multiple people with the same name; prefer the phone on the original sale.</p>
        <form className="privacy-request-form" onSubmit={(event) => void submitCustomerAction(event, onExportCustomer)}>
          <label>Customer name<input name="customer_name" maxLength="100" autoComplete="off" /></label>
          <label>Phone number<input name="customer_phone" type="tel" maxLength="32" autoComplete="off" /></label>
          <label>Identity verification method<select required name="verification_method" defaultValue=""><option value="" disabled>Choose method</option><option value="in_person">In person</option><option value="callback_to_on_file">Callback to number already on file</option><option value="other">Other approved method</option></select></label>
          <label className="privacy-consent"><input required type="checkbox" name="identity_verified" /><span>I verified the requester's identity using the selected method and will not store their verification documents here.</span></label>
          <button type="submit" className="secondary-button" disabled={requestBusy}>Verify and export matching sales</button>
        </form>
      </section>
      <section className="panel privacy-action-panel">
        <div className="panel-heading"><div><span className="panel-kicker">CUSTOMER ERASURE REQUEST</span><h2>Remove customer contact details</h2></div></div>
        <p>After identity verification, this removes the matching name and phone from sales while leaving de-identified financial/stock transaction details. If searching by name alone, all exact name matches may be anonymized; use the phone on the original sale when available.</p>
        <form className="privacy-request-form" onSubmit={(event) => void submitCustomerAction(event, onEraseCustomer)}>
          <label>Customer name<input name="customer_name" maxLength="100" autoComplete="off" /></label>
          <label>Phone number<input name="customer_phone" type="tel" maxLength="32" autoComplete="off" /></label>
          <label>Identity verification method<select required name="verification_method" defaultValue=""><option value="" disabled>Choose method</option><option value="in_person">In person</option><option value="callback_to_on_file">Callback to number already on file</option><option value="other">Other approved method</option></select></label>
          <label className="privacy-consent"><input required type="checkbox" name="identity_verified" /><span>I verified the requester's identity and confirm they asked the store to remove their contact details.</span></label>
          <button type="submit" className="primary-button privacy-danger-button" disabled={requestBusy}>Verify and anonymize</button>
        </form>
      </section>
    </div>

    <section className="panel privacy-history-panel">
      <div className="panel-heading"><div><span className="panel-kicker">ACCESS & CHANGE HISTORY</span><h2>Recent audit events</h2></div><span className="channel-tag">Latest {auditEvents.length}</span></div>
      {auditEvents.length ? <div className="privacy-audit-list">{auditEvents.map((event) => <div className="privacy-audit-row" key={event.id}><strong>{event.event_type.replaceAll('_', ' ')}</strong><span>{event.collection || 'Store data'}{event.record_count !== null ? ` · ${event.record_count} records` : ''}</span><time>{new Date(event.created_at).toLocaleString('en-IN')}</time></div>)}</div> : <div className="calendar-empty"><strong>No audit events yet.</strong><p>Changes and privacy requests appear here after the migration is applied.</p></div>}
      <p className="detail-note">Audit entries record operation, collection, time, and actor metadata—not the changed customer content. They are tenant-scoped and disappear if the store account is deleted.</p>
    </section>

    <section className="panel privacy-history-panel">
      <div className="panel-heading"><div><span className="panel-kicker">VERIFIED REQUEST LOG</span><h2>Completed customer erasure requests</h2></div><span className="channel-tag">{privacyRequests.length}</span></div>
      {privacyRequests.length ? <div className="privacy-audit-list">{privacyRequests.map((request) => <div className="privacy-audit-row" key={request.id}><strong>Customer erasure completed</strong><span>{request.verification_method.replaceAll('_', ' ')} · {request.records_anonymized} records anonymized</span><time>{new Date(request.completed_at).toLocaleString('en-IN')}</time></div>)}</div> : <div className="calendar-empty"><strong>No completed requests.</strong><p>Request logs intentionally do not retain the customer's name or phone.</p></div>}
    </section>
    <section className="panel privacy-action-panel">
      <div className="panel-heading"><div><span className="panel-kicker">STORE ACCOUNT CLOSURE</span><h2>Account deletion requires an operations process</h2></div></div>
      <p>This browser app cannot delete a Google Identity Platform account or coordinate statutory retention. Do not promise store-account deletion until a privileged, monitored process is in place and the store has exported anything it must retain. Configure and monitor a privacy contact before accepting requests.</p>
      {privacySettings.privacy_contact_email && <a className="secondary-button" href={`mailto:${encodeURIComponent(privacySettings.privacy_contact_email)}?subject=${encodeURIComponent('Store account closure request')}`}>Contact {privacySettings.privacy_contact_email}</a>}
    </section>
    <div className="footnote-card"><span className="footnote-icon"><Icon name="alert" size={17} /></span><p><strong>Launch readiness is still conditional.</strong><br />Configure a monitored privacy contact, jurisdiction-specific notice/consent, a supported GCP region and vendor terms, scheduled retention, backup/restore, incident response, and an account-closure process reviewed by qualified Indian privacy/accounting counsel before using real customer data.</p></div>
  </>
}

function NewMedicines({ onSave, notes }) {
  return <>
    <PageHeading eyebrow="A NOTE FOR LATER" title="Something new on the shelf?" description="Keep a simple list of medicines you'd like to look into or bring in." />
    <div className="new-medicine-grid"><section className="panel note-form-panel"><div className="panel-heading" data-tour-target="New medicines"><div><span className="panel-kicker">YOUR LITTLE WISHLIST</span><h2>Note a new medicine</h2></div><span className="note-form-icon"><Icon name="bookmark" size={18} /></span></div><form className="note-form" onSubmit={onSave}><label>Medicine name<input required name="medicine" placeholder="e.g. New brand or formulation" /></label><label>Company / manufacturer<input name="company" placeholder="If you know it" /></label><button type="submit" className="primary-button"><Icon name="plus" size={16} /> Add to my list</button><p className="detail-note">Keep notes about products only; do not enter customer or health information.</p></form></section><section className="panel notes-panel"><div className="panel-heading"><div><span className="panel-kicker">WHEN YOU HAVE A MOMENT</span><h2>On your list</h2></div><span className="notes-count">{notes.length}</span></div>{notes.length ? notes.map((note, index) => <div className="note-item" key={`${note.name}-${index}`}><MedicineThumb tone={index % 2 ? 'lavender' : 'mint'} /><div className="note-item-copy"><strong>{note.name}</strong><span>{note.company} · Noted {note.date}</span></div><span className="status-pill status-pending">{note.status}</span></div>) : <div className="notes-empty"><span className="empty-icon"><Icon name="bookmark" size={20} /></span><strong>A fresh page</strong><p>Your notes will find a home here.</p></div>}</section></div>
  </>
}

function Reports({ stockCount, sales, purchases, onOpenInventory }) {
  const [range, setRange] = useState('12m')
  const [series, setSeries] = useState('all')
  const [today] = useState(() => {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    return date
  })
  const previousMonthDays = new Date(today.getFullYear(), today.getMonth(), 0).getDate()
  const oneMonthAgo = new Date(today.getFullYear(), today.getMonth() - 1, Math.min(today.getDate(), previousMonthDays))
  const rangeStart = range === '12m'
    ? new Date(today.getFullYear(), today.getMonth() - 11, 1)
    : range === '7d'
      ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)
      : oneMonthAgo
  const rangeEnd = new Date(today)
  rangeEnd.setDate(rangeEnd.getDate() + 1)
  const rangeLabels = { '7d': 'Last 7 days', '1m': 'Last 1 month', '12m': 'Last 12 months' }
  const daysInRange = Math.floor((today.getTime() - rangeStart.getTime()) / 86_400_000) + 1
  const dateFor = (record) => {
    const value = record.createdAt || record.date
    const date = value ? new Date(value) : null
    return date && !Number.isNaN(date.getTime()) ? date : null
  }
  const inRange = (record) => {
    const date = dateFor(record)
    return date && date >= rangeStart && date < rangeEnd
  }
  const rangeSales = sales.filter(inRange)
  const rangePurchases = purchases.filter(inRange)
  const totalFor = (records) => records.reduce((sum, record) => sum + Number(record.amount || 0), 0)
  const bucketCount = range === '12m' ? 12 : range === '1m' ? Math.ceil(daysInRange / 7) : 7
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    let start
    let end
    let label
    if (range === '12m') {
      start = new Date(today.getFullYear(), today.getMonth() - 11 + index, 1)
      end = new Date(start.getFullYear(), start.getMonth() + 1, 1)
      label = start.toLocaleDateString('en-IN', { month: 'short' })
    } else {
      start = new Date(rangeStart)
      start.setDate(start.getDate() + index * (range === '1m' ? 7 : 1))
      end = new Date(start)
      end.setDate(end.getDate() + (range === '1m' ? 7 : 1))
      label = range === '1m' ? `Week ${index + 1}` : start.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })
    }
    const amountInBucket = (records) => records.filter((record) => {
      const date = dateFor(record)
      return date && date >= start && date < end
    }).reduce((sum, record) => sum + Number(record.amount || 0), 0)
    return { key: `${range}-${index}`, label, sales: amountInBucket(rangeSales), purchases: amountInBucket(rangePurchases) }
  })
  const showSales = series !== 'purchases'
  const showPurchases = series !== 'sales'
  const maxAmount = Math.max(1, ...buckets.flatMap((bucket) => [
    ...(showSales ? [bucket.sales] : []),
    ...(showPurchases ? [bucket.purchases] : []),
  ]))
  const salesTotal = totalFor(rangeSales)
  const purchasesTotal = totalFor(rangePurchases)
  const visibleRecordCount = (showSales ? rangeSales.length : 0) + (showPurchases ? rangePurchases.length : 0)
  return <>
    <PageHeading eyebrow="THE BIGGER PICTURE" title="Your store, in perspective." description="A clear look at how your sales, purchases, and shelves are doing." />
    <div className="stats-grid"><StatCard label="Total sales" value={money(salesTotal)} change={`${rangeSales.length} recorded bills · ${rangeLabels[range]}`} caption="select to show sales" icon="trend" tone="mint" selected={series === 'sales'} onClick={() => setSeries('sales')} /><StatCard label="Total purchases" value={money(purchasesTotal)} change={`${rangePurchases.length} received purchases · ${rangeLabels[range]}`} caption="select to show purchases" icon="cart" tone="peach" selected={series === 'purchases'} onClick={() => setSeries('purchases')} /><StatCard label="Available units" value={stockCount.toLocaleString('en-IN')} change="Across all medicines" caption="select to review inventory" icon="box" tone="blue" onClick={onOpenInventory} /><StatCard label="Saved transactions" value={(rangeSales.length + rangePurchases.length).toLocaleString('en-IN')} change={`Sales and purchases · ${rangeLabels[range]}`} caption="select to show both series" icon="chart" tone="lavender" selected={series === 'all'} onClick={() => setSeries('all')} /></div>
    <section className="panel report-panel"><div className="panel-heading" data-tour-target="Reports"><div><span className="panel-kicker">RECORDED TRANSACTIONS</span><h2>Sales & purchases</h2></div><div className="report-period"><FilterSelect label="Filter reports by date range" value={range} options={[{ value: '7d', label: 'Last 7 days', description: 'Focus on the most recent activity' }, { value: '1m', label: 'Last 1 month', description: 'Review recent monthly activity' }, { value: '12m', label: 'Last 12 months', description: 'See the longer-term pattern' }]} onChange={setRange} /></div></div>{visibleRecordCount ? <div className="report-chart">{buckets.map((bucket) => <div className="report-chart-group" key={bucket.key}><div className="report-bars">{showSales && <span title={`Sales: ${money(bucket.sales)}`} style={{ height: `${bucket.sales ? bucket.sales / maxAmount * 100 : 0}%` }}></span>}{showPurchases && <i title={`Purchases: ${money(bucket.purchases)}`} style={{ height: `${bucket.purchases ? bucket.purchases / maxAmount * 100 : 0}%` }}></i>}</div><small>{bucket.label}</small></div>)}</div> : <div className="report-empty">No saved {series === 'all' ? 'sales or purchases' : series} in {rangeLabels[range].toLowerCase()}.</div>}<div className="report-legend"><button type="button" aria-pressed={series === 'sales'} onClick={() => setSeries(series === 'sales' ? 'all' : 'sales')}><i className="legend-dot"></i> Sales</button><button type="button" aria-pressed={series === 'purchases'} onClick={() => setSeries(series === 'purchases' ? 'all' : 'purchases')}><i className="legend-dot legend-purchase"></i> Purchases</button></div></section>
    <div className="footnote-card"><span className="footnote-icon"><Icon name="chart" size={17} /></span><p><strong>Reports use saved records.</strong><br />No projected, sample, or illustrative totals are shown. Confirm reports against your original accounting records.</p></div>
  </>
}

function Insights({ medicines, lowStock, outOfStock, onSelectInsight }) {
  const best = medicines.slice().sort((a, b) => b.sales - a.sales)[0]
  const slow = medicines.slice().sort((a, b) => a.sales - b.sales)[0]
  return <>
    <PageHeading eyebrow="A FRESH PERSPECTIVE" title={<>Little patterns. <em>Better days.</em></>} description="Practical observations to help you stay a step ahead. This preview uses simple stock and sales rules." action={<span className="ai-ready"><i></i> Insights are up to date</span>} />
    <div className="ai-hero" data-tour-target="AI insights"><div className="ai-hero-icon"><Icon name="spark" size={22} /></div><div><span>YOUR STORE DATA</span><h2>A few things worth noticing.</h2><p>These are operational summaries calculated from the inventory you have recorded.</p></div><div className="ai-hero-orb">✳</div></div>
    <div className="insights-grid"><InsightCard icon="trend" tone="mint" tag="MOVING WELL" title={`${best?.name || 'Top sellers'}${best ? ' is a favourite.' : ' will appear here.'}`} description={best ? `${best.sales} units sold according to your saved inventory. Consider checking availability before reordering.` : 'Add medicines and record sales to calculate best sellers from your store data.'} onSelect={() => onSelectInsight({ icon: 'trend', tone: 'mint', tag: 'MOVING WELL', title: best ? `${best.name} is a favourite.` : 'Top sellers will appear here.', description: best ? `${best.sales} units sold according to your saved inventory.` : 'No inventory or sales data is available yet.', recommendation: 'Review stock on hand and confirm demand with your supplier before reordering.' })} /><InsightCard icon="alert" tone="peach" tag="A GENTLE NUDGE" title={`${lowStock.length + outOfStock.length} items could use a look.`} description={`${outOfStock.length} medicines are out of stock and ${lowStock.length} are running low, based on your saved inventory.`} onSelect={() => onSelectInsight({ icon: 'alert', tone: 'peach', tag: 'A GENTLE NUDGE', title: 'Stock may need a look.', description: `${outOfStock.length} medicines are out of stock and ${lowStock.length} are running low.`, recommendation: 'Review the out-of-stock list, then confirm requirements and supplier availability.' })} /><InsightCard icon="box" tone="lavender" tag="A MOMENT TO REVIEW" title={`${slow?.name || 'Inventory trends'}${slow ? ' is moving more slowly.' : ' need saved sales.'}`} description={slow ? `${slow.sales} units sold as recorded in your inventory. Review expiry dates and demand before your next purchase.` : 'Record sales to compare medicine movement.'} onSelect={() => onSelectInsight({ icon: 'box', tone: 'lavender', tag: 'A MOMENT TO REVIEW', title: slow ? `${slow.name} sales.` : 'Inventory trends need saved sales.', description: slow ? `${slow.sales} units sold according to your saved inventory.` : 'No sales data is available yet.', recommendation: 'Review the product expiry date and compare actual sales before adjusting purchases.' })} /><InsightCard icon="spark" tone="blue" tag="A USEFUL REMINDER" title="Protect customer privacy." description="Only save customer contact details when needed. Do not use this app to store diagnoses or clinical notes." onSelect={() => onSelectInsight({ icon: 'spark', tone: 'blue', tag: 'A USEFUL REMINDER', title: 'Protect customer privacy.', description: 'Collect only information needed for store operations.', recommendation: 'Do not store clinical notes or sensitive health information here; consult your privacy obligations before collecting personal data.' })} /></div>
    <div className="ai-disclaimer"><Icon name="check" size={15} /><span>Operational summaries only; these are not medical advice and do not determine treatment suitability.</span></div>
  </>
}

function InsightCard({ icon, tone, tag, title, description, onSelect }) {
  return <article className="panel insight-detail" role="button" tabIndex={0} aria-label={`View insight: ${title}`} onClick={onSelect} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect() } }}><span className={`stat-icon icon-${tone}`}><Icon name={icon} size={17} /></span><span className="panel-kicker">{tag}</span><h3>{title}</h3><p>{description}</p><span className="text-button">View details <Icon name="arrow" size={14} /></span></article>
}

function TransactionDialog({ type, medicines, initialCompany, initialMedicineId, privacySettings, allowCustomerDetails, allowPrescriptionSales, onClose, onOpenPrivacySettings, onSave }) {
  const isPurchase = type === 'purchase'
  const availableMedicines = isPurchase ? medicines : medicines.filter((item) => item.stock > 0 && (allowPrescriptionSales || !item.prescription_required))
  const initialMedicine = isPurchase
    ? availableMedicines.find((item) => item.id === Number(initialMedicineId))
      || availableMedicines.find((item) => item.company === initialCompany)
      || availableMedicines[0]
    : undefined
  const [medicineId, setMedicineId] = useState(String(initialMedicine?.id || ''))
  const selectedMedicine = availableMedicines.find((item) => item.id === Number(medicineId))
  const [unitPrice, setUnitPrice] = useState(String(selectedMedicine?.price || ''))

  function submit(event) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    onSave({
      type,
      medicineId,
      quantity: formData.get('quantity'),
      unitPrice: formData.get('unitPrice'),
      customer: formData.get('customer'),
      phone: formData.get('phone'),
      customerConsent: formData.get('customerConsent') === 'on',
      pharmacistReviewCompleted: formData.get('pharmacistReviewCompleted') === 'on',
    })
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <form className="medicine-modal transaction-modal" onSubmit={submit}>
      <div className="modal-heading"><div><span className="section-eyebrow">{isPurchase ? 'RECEIVED STOCK' : 'CUSTOMER SALE'}</span><h2>{isPurchase ? 'Record a purchase' : 'Record a sale'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
      <label>Medicine<select required disabled={!availableMedicines.length} value={medicineId} onChange={(event) => { setMedicineId(event.target.value); setUnitPrice(String(availableMedicines.find((item) => item.id === Number(event.target.value))?.price || '')) }}>{!isPurchase && <option value="">Select a medicine</option>}{availableMedicines.map((item) => <option value={item.id} key={item.id}>{item.name} · {item.company || 'Company not listed'} ({item.stock} in stock)</option>)}</select></label>
      {!availableMedicines.length && <p className="detail-note" role="status">{isPurchase ? 'Add a medicine to the inventory before recording a purchase.' : allowPrescriptionSales ? 'No in-stock medicines are available to sell.' : 'No in-stock non-prescription medicines are available. Ask the owner/pharmacist to handle prescription-required items.'}</p>}
      {selectedMedicine && <div className="transaction-stock-note"><Icon name="box" size={15} /> Current stock <strong>{selectedMedicine.stock}</strong> · {selectedMedicine.company || 'Company not listed'}</div>}
      <div className="form-row"><label>Quantity<input required name="quantity" type="number" min="1" step="1" placeholder="Units" /></label><label>Unit {isPurchase ? 'cost' : 'price'} (₹)<input required name="unitPrice" type="number" min="0.01" step="0.01" value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} placeholder="0.00" /></label></div>
      {!isPurchase && selectedMedicine?.prescription_required && <label className="privacy-consent"><input required type="checkbox" name="pharmacistReviewCompleted" /><span>I am the responsible pharmacist and have reviewed prescription requirements and eligibility for sale.</span></label>}
      {isPurchase ? <label>Supplier / company<input value={selectedMedicine?.company || initialCompany} readOnly /></label> : allowCustomerDetails ? <><div className="form-row"><label>Customer name<input name="customer" maxLength="100" autoComplete="off" placeholder="Optional" /></label><label>Phone number<input name="phone" type="tel" maxLength="32" autoComplete="off" placeholder="Optional" /></label></div><label className="privacy-consent"><input name="customerConsent" type="checkbox" disabled={!privacySettings.privacy_contact_email} /> <span>I confirm the customer was told their name/phone and medicine sale may be kept for store records and shown to the owner as a read-only reference on a future visit, for up to {privacySettings.customer_retention_months} months of inactivity, and explicitly agreed. The history does not recommend or authorize a repeat sale. Privacy contact: {privacySettings.privacy_contact_email || 'not configured'}.</span></label>{!privacySettings.privacy_contact_email && <div className="detail-note">A monitored privacy contact must be configured before saving customer details. <button type="button" className="text-button" onClick={onOpenPrivacySettings}>Open Privacy & data settings</button></div>}<div className="detail-note">Leave customer details blank if they do not agree. Do not enter diagnoses, prescriptions, dosage instructions, or clinical notes. Notice version {customerPrivacyNoticeVersion}.</div></> : <div className="detail-note">Customer contact details are restricted to the store owner. Do not enter customer-identifying information here.</div>}
      <div className="detail-note">{isPurchase ? 'On save, quantity is added to stock and this purchase is saved in Purchases.' : 'On save, quantity is deducted from stock and added to medicine sales.'}</div>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button"><Icon name="check" size={15} /> Save {isPurchase ? 'purchase' : 'sale'}</button></div>
    </form>
  </div>
}

function DetailDialog({ detail, onClose, onNavigate }) {
  const isOrder = detail.type === 'order'
  const isNotification = detail.type === 'notification'
  const order = detail.data
  const insight = detail.data
  const notification = detail.data
  return <div className="modal-backdrop detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }} onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}>
    <section className="detail-dialog" role="dialog" aria-modal="true" aria-labelledby="detail-title">
      <div className="modal-heading"><div><span className="section-eyebrow">{isOrder ? 'ONLINE ORDER · PROVIDER DATA' : isNotification ? 'STORE NOTIFICATION' : insight.tag}</span><h2 id="detail-title">{isOrder ? `Order ${order.id}` : isNotification ? notification.title : insight.title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close details"><Icon name="close" /></button></div>
      {isOrder ? <><div className="detail-order-summary"><span className="customer-avatar avatar-mint">{order.customer.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span><div><strong>{order.customer}</strong><span>{order.time} · {order.items}</span></div><span className="status-pill status-pending">{order.status}</span></div><div className="detail-info-grid"><div><span>ORDER TOTAL</span><strong>{order.amount}</strong></div><div><span>ORDER SOURCE</span><strong>{order.source || 'Connected provider'}</strong></div></div><p className="detail-note">Order details were received from a configured provider connection.</p></> : isNotification ? <><div className={`detail-feature-icon icon-${notification.tone || 'mint'}`}><Icon name={notificationIcon(notification.kind)} size={21} /></div><p className="detail-description">{notification.detail}</p><div className="detail-notification-meta"><span>Received</span><strong>{notification.time || (notification.createdAt ? new Date(notification.createdAt).toLocaleString('en-IN') : 'Recent')}</strong></div>{notification.page && <p className="detail-note">Related section: {notification.page}</p>}</> : <><div className={`detail-feature-icon icon-${insight.tone}`}><Icon name={insight.icon} size={21} /></div><p className="detail-description">{insight.description}</p><div className="detail-recommendation"><strong>Consider</strong><p>{insight.recommendation}</p></div><p className="detail-note">Operational observation based on saved inventory. This is not medical advice.</p></>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Close</button>{isNotification && notification.page ? <button type="button" className="primary-button" onClick={() => { onClose(); onNavigate(notification.page) }}>Open related section <Icon name="arrow" size={15} /></button> : !isOrder && !isNotification && <button type="button" className="primary-button" onClick={onClose}>Got it <Icon name="check" size={15} /></button>}</div>
    </section>
  </div>
}

function Connections({ medicines, onPurchase }) {
  const reorderMedicines = medicines.filter((medicine) => medicine.stock <= 20)
  const supplierGroups = reorderMedicines.reduce((groups, medicine) => {
    const company = medicine.company?.trim() || 'Company not listed'
    if (!groups[company]) groups[company] = []
    groups[company].push(medicine)
    return groups
  }, {})
  const suppliers = Object.entries(supplierGroups)
    .map(([company, items]) => ({
      company,
      items: items.sort((a, b) => b.sales - a.sales),
      urgency: items.reduce((score, item) => score + (item.stock === 0 ? 100 : 20 - item.stock) + item.sales / 10, 0),
      site: getSupplierSite(company),
    }))
    .sort((a, b) => b.urgency - a.urgency)

  return <>
    <PageHeading eyebrow="REORDERING, MADE A LITTLE EASIER" title="Your suppliers, by what’s needed." description="Suggested from your low-stock medicines and recorded sales. Choose a company to search its public site or record a received purchase." />
    <div className="connection-banner"><span className="connection-banner-icon"><Icon name="spark" size={20} /></span><div><strong>Based on your shelves, not a medical recommendation.</strong><p>Companies are grouped from inventory records. Low stock and faster-moving items appear first. Public searches do not confirm price, stock, or supplier authorization.</p></div></div>
    {suppliers.length > 0 ? <div className="supplier-list">{suppliers.map((supplier, index) => <article className={`panel supplier-card supplier-tone-${index % 4}`} key={supplier.company}>
      <div className="supplier-card-top"><span className="supplier-icon"><Icon name="cart" size={19} /></span><span className={`supplier-priority priority-${index % 4}`}>{supplier.items.some((item) => item.stock === 0) ? 'Out of stock' : 'Running low'}</span></div>
      <div className="supplier-heading" data-tour-target={index === 0 ? 'Connections' : undefined}><div><span className="panel-kicker">SUGGESTED SUPPLIER</span><h2>{supplier.company}</h2></div><span className="supplier-medicine-count">{supplier.items.length} {supplier.items.length === 1 ? 'medicine' : 'medicines'} to review</span></div>
      <div className="supplier-medicines">{supplier.items.slice(0, 4).map((medicine) => <div className="supplier-medicine" key={medicine.id}><MedicineProductImage medicineId={medicine.id} name={medicine.name} imageUrl={medicine.image_url} imageAvailable={medicine.image_available} variant="compact" /><div className="supplier-medicine-copy"><strong>{medicine.name}</strong><span>{medicine.brand} · {medicine.sales} sold</span></div><span className={`stock-badge ${medicine.stock === 0 ? 'stock-zero' : 'stock-low'}`}>{medicine.stock === 0 ? 'Out of stock' : `${medicine.stock} left`}</span></div>)}</div>
      {supplier.items.length > 4 && <span className="supplier-extra">and {supplier.items.length - 4} more low-stock medicines</span>}
      <div className="supplier-actions">{supplier.site ? <a className="secondary-button" href={supplierSearchUrl(supplier.site, supplier.items[0].name)} target="_blank" rel="noreferrer"><Icon name="search" size={15} /> Search on {supplier.site.name} site <Icon name="arrow" size={13} /></a> : <a className="secondary-button" href={`https://www.google.com/search?q=${encodeURIComponent(`${supplier.company} ${supplier.items[0].name} official website`)}`} target="_blank" rel="noreferrer"><Icon name="search" size={15} /> Search supplier online <Icon name="arrow" size={13} /></a>}<button className="primary-button" onClick={() => onPurchase(supplier.company, supplier.items[0].id)}><Icon name="plus" size={15} /> Record purchase</button></div>
      <span className="supplier-site-note">{supplier.site ? `Search is limited to ${supplier.site.domain}; availability is not verified.` : 'No official company domain configured; opening a general web search.'}</span>
    </article>)}</div> : <section className="panel supplier-empty" data-tour-target="Connections"><span className="empty-icon"><Icon name="check" size={20} /></span><strong>All stocked up for now.</strong><p>Supplier suggestions will appear when medicines have 20 units or fewer.</p><button className="secondary-button" onClick={() => onPurchase('', medicines[0]?.id)}><Icon name="plus" size={15} /> Record a purchase</button></section>}
    <div className="footnote-card"><span className="footnote-icon"><Icon name="alert" size={17} /></span><p><strong>Purchase tracking stays with your store.</strong><br />Recording a received purchase here adds units to inventory and saves the supplier, medicine, quantity, unit cost, and date in Purchases. Supplier links open public search results only; live supplier stock and ordering require an approved provider API.</p></div>
  </>
}

export default App
