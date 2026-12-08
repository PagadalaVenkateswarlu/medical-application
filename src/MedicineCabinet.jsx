import { useEffect, useState } from 'react'
import { apiRequest } from './lib/api'
import { isLocalDemoMode } from './lib/localDemoMode'
import './MedicineCabinet.css'

const emptyForm = {
  medicine_name: '',
  strength: '',
  expiry_date: '',
  quantity: '1',
  pack_condition: '',
  storage_type: '',
  batch_number: '',
  is_controlled: false,
  is_injectable: false,
  prescription_required: false,
}
const defaultDisclaimer = "Always follow your doctor's advice before use."
const consentNoticeVersion = 'medicine-cabinet-2026-12-07-v1'
const photoConsentNoticeVersion = 'medicine-cabinet-photo-2026-12-16-v1'
const maximumPackPhotoBytes = 5 * 1024 * 1024
const packPhotoMediaTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

function reasonMessage(reasons, code) {
  return reasons.find((reason) => reason.code === code)?.message
}

export default function MedicineCabinet() {
  const offlineDemo = isLocalDemoMode()
  const [items, setItems] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [formOpen, setFormOpen] = useState(false)
  const [packPhoto, setPackPhoto] = useState(null)
  const [packPhotoInputKey, setPackPhotoInputKey] = useState(0)
  const [ocrText, setOcrText] = useState('')
  const [ocrBusy, setOcrBusy] = useState(false)
  const [capabilities, setCapabilities] = useState(null)
  const [savedPhoto, setSavedPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [consentGranted, setConsentGranted] = useState(false)
  const [photoConsentGranted, setPhotoConsentGranted] = useState(false)
  const [consentChecked, setConsentChecked] = useState(false)
  const [consentBusy, setConsentBusy] = useState(false)
  const [photoConsentChecked, setPhotoConsentChecked] = useState(false)
  const [photoConsentBusy, setPhotoConsentBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!packPhoto?.previewUrl) return undefined
    const url = packPhoto.previewUrl
    return () => URL.revokeObjectURL(url)
  }, [packPhoto?.previewUrl])

  useEffect(() => {
    if (!savedPhoto?.url) return undefined
    const url = savedPhoto.url
    return () => URL.revokeObjectURL(url)
  }, [savedPhoto?.url])

  useEffect(() => {
    let active = true
    void apiRequest('/api/customer/consents')
      .then(async (records) => {
        const consent = records.find((record) => record.purpose === 'medicine_cabinet' && record.granted)
        const photoConsent = records.find((record) => record.purpose === 'medicine_cabinet_photo' && record.granted)
        if (!active) return
        setConsentGranted(Boolean(consent))
        setPhotoConsentGranted(Boolean(photoConsent))
        if (!consent) return
        const [cabinetItems, providerCapabilities] = await Promise.all([
          apiRequest('/api/medicine-cabinet'),
          apiRequest('/api/medicine-cabinet/capabilities'),
        ])
        if (active) {
          setItems(cabinetItems)
          setCapabilities(providerCapabilities)
        }
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load your medicine cabinet or consent status.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  async function updateConsent(granted) {
    if (!granted && !window.confirm('Revoke cabinet consent and permanently delete all medicines saved here?')) return
    setConsentBusy(true)
    setError('')
    setNotice('')
    try {
      await apiRequest('/api/customer/consents', {
        method: 'PUT',
        body: {
          purpose: 'medicine_cabinet',
          granted,
          notice_version: consentNoticeVersion,
        },
      })
      setConsentGranted(granted)
      setConsentChecked(false)
      setFormOpen(false)
      if (!granted) {
        setPhotoConsentGranted(false)
        setItems([])
        setSavedPhoto(null)
      }
      setNotice(granted
        ? 'Cabinet consent recorded. You can now save private medicine details.'
        : 'Consent revoked and saved cabinet items deleted.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update cabinet consent.')
    } finally {
      setConsentBusy(false)
    }
  }

  async function updatePhotoConsent(granted) {
    if (!granted && !window.confirm('Revoke photo/OCR consent and permanently delete saved cabinet photos?')) return
    setPhotoConsentBusy(true)
    setError('')
    setNotice('')
    try {
      await apiRequest('/api/customer/consents', {
        method: 'PUT',
        body: {
          purpose: 'medicine_cabinet_photo',
          granted,
          notice_version: photoConsentNoticeVersion,
        },
      })
      setPhotoConsentGranted(granted)
      setPhotoConsentChecked(false)
      setOcrText('')
      setSavedPhoto(null)
      if (!granted) {
        setItems((current) => current.map((item) => ({ ...item, photo_available: false })))
      }
      setNotice(granted
        ? offlineDemo
          ? 'Mock photo consent recorded. The selected image stays on this device and OCR text is simulated.'
          : 'Photo consent recorded. Secure photo storage and local OCR are available only when configured.'
        : 'Photo consent revoked and saved cabinet photos deleted.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update photo consent.')
    } finally {
      setPhotoConsentBusy(false)
    }
  }

  async function addItem(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const created = await apiRequest('/api/medicine-cabinet', {
        method: 'POST',
        body: {
          ...form,
          medicine_name: form.medicine_name.trim(),
          strength: form.strength.trim() || null,
          expiry_date: form.expiry_date.trim(),
          quantity: Number(form.quantity),
          batch_number: form.batch_number.trim() || null,
        },
      })
      let savedItem = created
      let savedNotice = 'Medicine saved to your private cabinet.'
      if (packPhoto && photoConsentGranted && capabilities?.photo_storage_available) {
        try {
          await apiRequest(`/api/medicine-cabinet/${created.id}/photo`, {
            method: 'PUT',
            body: packPhoto.file,
          })
          savedItem = { ...created, photo_available: true }
          savedNotice = offlineDemo
            ? 'Mock medicine and photo saved on this device.'
            : 'Medicine and encrypted photo saved to your private cabinet.'
        } catch (cause) {
          savedNotice = `Medicine saved, but its photo was not saved: ${cause instanceof Error ? cause.message : 'photo upload failed.'}`
        }
      } else if (packPhoto) {
        savedNotice = photoConsentGranted
          ? 'Medicine saved. Photo storage is unavailable, so the photo was only previewed on this device.'
          : 'Medicine saved. The photo was only previewed on this device; photo consent was not granted.'
      }
      setItems((current) => [...current, savedItem].sort((left, right) => left.expiry_date.localeCompare(right.expiry_date)))
      setForm(emptyForm)
      setFormOpen(false)
      setPackPhoto(null)
      setPackPhotoInputKey((current) => current + 1)
      setOcrText('')
      setNotice(savedNotice)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this medicine.')
    } finally {
      setBusy(false)
    }
  }

  function choosePackPhoto(event) {
    const file = event.target.files?.[0]
    setError('')
    setOcrText('')
    if (!file) {
      setPackPhoto(null)
      return
    }
    if (!packPhotoMediaTypes.has(file.type)) {
      setPackPhoto(null)
      setPackPhotoInputKey((current) => current + 1)
      setError('Choose a JPEG, PNG, or WebP pack photo.')
      return
    }
    if (file.size < 1 || file.size > maximumPackPhotoBytes) {
      setPackPhoto(null)
      setPackPhotoInputKey((current) => current + 1)
      setError('Pack photos must be non-empty and no larger than 5 MB.')
      return
    }
    try {
      setPackPhoto({
        previewUrl: URL.createObjectURL(file),
        mediaType: file.type,
        sizeBytes: file.size,
        file,
      })
    } catch (previewError) {
      setPackPhoto(null)
      setError(previewError instanceof Error
        ? `Could not preview this image: ${previewError.message}`
        : 'Could not preview this image.')
    }
  }

  async function runLocalOcr() {
    if (!packPhoto || !photoConsentGranted) return
    setOcrBusy(true)
    setError('')
    setOcrText('')
    try {
      const result = await apiRequest('/api/medicine-cabinet/ocr', {
        method: 'POST',
        body: packPhoto.file,
      })
      setOcrText(result.text || 'No readable text was found. Enter the details manually.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Local OCR could not read this photo.')
    } finally {
      setOcrBusy(false)
    }
  }

  async function viewSavedPhoto(item) {
    setError('')
    try {
      const image = await apiRequest(`/api/medicine-cabinet/${item.id}/photo`, {
        responseType: 'blob',
      })
      setSavedPhoto({ itemId: item.id, url: URL.createObjectURL(image) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the saved photo.')
    }
  }

  async function removeSavedPhoto(item) {
    setError('')
    try {
      await apiRequest(`/api/medicine-cabinet/${item.id}/photo`, { method: 'DELETE' })
      setItems((current) => current.map((entry) => entry.id === item.id
        ? { ...entry, photo_available: false }
        : entry))
      if (savedPhoto?.itemId === item.id) setSavedPhoto(null)
      setNotice('Saved medicine photo deleted.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete the saved photo.')
    }
  }

  async function attachPhotoToItem(item, event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!packPhotoMediaTypes.has(file.type)) {
      setError('Choose a JPEG, PNG, or WebP pack photo.')
      return
    }
    if (file.size < 1 || file.size > maximumPackPhotoBytes) {
      setError('Pack photos must be non-empty and no larger than 5 MB.')
      return
    }
    setError('')
    try {
      await apiRequest(`/api/medicine-cabinet/${item.id}/photo`, {
        method: 'PUT',
        body: file,
      })
      setItems((current) => current.map((entry) => entry.id === item.id
        ? { ...entry, photo_available: true }
        : entry))
      setNotice(offlineDemo ? 'Mock photo saved on this device.' : 'Encrypted photo saved to your private cabinet.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this photo.')
    }
  }

  async function removeItem(item) {
    if (!window.confirm(`Remove ${item.medicine_name} from your cabinet?`)) return
    setError('')
    try {
      await apiRequest(`/api/medicine-cabinet/${item.id}`, { method: 'DELETE' })
      setItems((current) => current.filter((entry) => entry.id !== item.id))
      setNotice('Medicine removed from your cabinet.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove this medicine.')
    }
  }

  const sealedCount = items.filter((item) => item.pack_condition === 'sealed').length
  const expiringCount = items.filter((item) => item.status === 'Expiring soon').length
  const expiryReminders = items.filter((item) => item.expiry_reminder)
  const orderNotificationLabel = capabilities === null
    ? 'Status unavailable'
    : capabilities.order_notifications === 'mock_simulated'
      ? 'Mock event log · no messages are sent'
      : capabilities.order_notifications === 'store_dashboard_only'
      ? 'Store dashboard only · external email suppressed'
      : 'Store dashboard and configured email'
  const photoStorageLabel = capabilities === null
    ? 'Status unavailable'
    : capabilities.photo_mode === 'local_mock'
      ? 'Mock-only local device storage'
    : capabilities.photo_storage_available
      ? photoConsentGranted ? 'Configured · separate consent required' : 'Configured · photo consent required'
      : 'Unavailable · valid encryption keyring required'
  const ocrAvailabilityLabel = capabilities === null
    ? 'Status unavailable'
    : capabilities.ocr_mode === 'mock_text'
      ? 'Mock text only · image is not processed'
    : capabilities.ocr_available
      ? 'Available · local text draft only'
      : 'Unavailable · Tesseract not installed on API host'

  return <section className="medicine-cabinet" id="medicine-cabinet" aria-labelledby="medicine-cabinet-title">
    <header className="medicine-cabinet-heading">
      <div>
        <p className="storefront-eyebrow">PRIVATE MEDICINE RECORDS</p>
        <h2 id="medicine-cabinet-title">My cabinet</h2>
        <p>Track pack details and expiry dates. This private cabinet does not list or transfer medicines.</p>
      </div>
      {consentGranted && <button className="storefront-button" type="button" onClick={() => {
        if (formOpen) {
          setPackPhoto(null)
          setOcrText('')
          setPackPhotoInputKey((current) => current + 1)
        }
        setFormOpen(!formOpen)
      }} aria-expanded={formOpen}>
        {formOpen ? 'Close form' : 'Log a medicine'}
      </button>}
    </header>

    <div className="medicine-cabinet-stats" aria-label="Medicine cabinet summary">
      <div><strong>{sealedCount}</strong><span>Sealed</span></div>
      <div><strong>{expiringCount}</strong><span>Expiring soon</span></div>
      <div><strong>0</strong><span>Shared · unavailable</span></div>
    </div>

    <p className="medicine-cabinet-disclaimer">{items[0]?.safety_check?.disclaimer || defaultDisclaimer}</p>
    {offlineDemo && <p className="storefront-alert" role="note">MOCK DEMO ONLY. Cabinet entries, consent choices, photos, and simulated notifications stay on this device. OCR returns fixture text and does not process the selected image. Do not enter real personal or health information.</p>}
    <p className="medicine-cabinet-privacy">Sharing remains disabled pending country-specific legal review and authoritative recall and clinic checks. Expiry notices appear in the app when this cabinet is opened; background delivery is not configured. In mock mode, SMS and push events are recorded as simulations only and no message is sent. Mock photos stay in this browser or app storage; production photos require separate consent, an encryption keyring, and the database migration. Production OCR runs locally on the API host; every extracted detail must be checked and entered manually.</p>

    {consentGranted && <section className="medicine-cabinet-services" aria-labelledby="medicine-cabinet-services-title">
      <h3 id="medicine-cabinet-services-title">Notification and photo services</h3>
      <div className="medicine-cabinet-service-grid">
        <div><strong>Expiry reminders</strong><span>In-app when cabinet is opened</span></div>
        <div><strong>Order/request alerts</strong><span>{orderNotificationLabel}</span></div>
        <div><strong>SMS and remote push</strong><span>{capabilities?.offline_demo ? 'Mock only · no messages sent' : 'Off · no provider configured'}</span></div>
        <div><strong>{offlineDemo ? 'Local mock pack photos' : 'Encrypted pack photos'}</strong><span>{photoStorageLabel}</span></div>
        <div><strong>Local OCR</strong><span>{ocrAvailabilityLabel}</span></div>
      </div>
      <p>These controls do not send data to SMS, push, cloud-OCR, or AI providers. Mock delivery events are simulations only; production delivery requires separately approved providers.</p>
    </section>}

    {consentGranted && expiryReminders.length > 0 && <section className="medicine-cabinet-reminders" aria-labelledby="medicine-cabinet-reminders-title" role="status" aria-live="polite">
      <div><h3 id="medicine-cabinet-reminders-title">Expiry reminders</h3><p>In-app only. No SMS or push notification is sent.</p></div>
      <ul>{expiryReminders.map((item) => {
        const reminder = item.expiry_reminder
        const expiryText = reminder.days_remaining === 0
          ? 'expires today'
          : `expires in ${reminder.days_remaining} ${reminder.days_remaining === 1 ? 'day' : 'days'}`
        return <li key={item.id}><strong>{reminder.window_days}-day reminder</strong><span>{item.medicine_name} · {expiryText}</span></li>
      })}</ul>
    </section>}

    {consentGranted && <section className="medicine-cabinet-consent medicine-cabinet-photo-consent" aria-labelledby="medicine-cabinet-photo-consent-title">
    <h3 id="medicine-cabinet-photo-consent-title">Optional pack-photo and OCR consent</h3>
    <p>{offlineDemo
      ? 'A selected sample image is stored only in this device’s local demo storage. The OCR button returns fixture text; it does not inspect the image or contact a provider. Revoke consent to delete the local mock photo.'
      : 'A selected photo is sent to this app’s API and stored encrypted in its database. If local Tesseract is installed, OCR processes it on that API host. The image is not sent to an AI or external OCR provider and is not used to assess safety. Revoke consent to delete saved cabinet photos.'}</p>
    {photoConsentGranted
      ? <button type="button" className="medicine-cabinet-revoke" onClick={() => void updatePhotoConsent(false)} disabled={photoConsentBusy}>Revoke photo consent and delete saved photos</button>
      : <><label><input type="checkbox" checked={photoConsentChecked} onChange={(event) => setPhotoConsentChecked(event.target.checked)} /><span>{offlineDemo ? 'I agree to store a synthetic test photo locally and view mock OCR text.' : 'I agree to upload and store cabinet photos encrypted and to process them with local OCR when available.'}</span></label>
        <button type="button" className="storefront-button" onClick={() => void updatePhotoConsent(true)} disabled={!photoConsentChecked || photoConsentBusy}>{photoConsentBusy ? 'Saving…' : 'Agree to photo storage and OCR'}</button></>}
    </section>}

    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {notice && <p className="storefront-alert" role="status">{notice}</p>}

    {consentGranted
      ?       <button type="button" className="medicine-cabinet-revoke" onClick={() => void updateConsent(false)} disabled={consentBusy}>Revoke consent and delete cabinet data</button>
      : <section className="medicine-cabinet-consent" aria-labelledby="medicine-cabinet-consent-title">
        <h3 id="medicine-cabinet-consent-title">Private cabinet consent</h3>
        <p>Allow this account to store the medicine details below for your private cabinet. The information is not shown to pharmacies or other users. You can revoke this permission later; revoking deletes the cabinet entries. Do not enter diagnoses or upload prescriptions here.</p>
        <label><input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)} /><span>I agree to store these medicine details in my private cabinet.</span></label>
        <button type="button" className="storefront-button" onClick={() => void updateConsent(true)} disabled={!consentChecked || consentBusy}>{consentBusy ? 'Saving…' : 'Agree and continue'}</button>
      </section>}

    {consentGranted && formOpen && <form className="medicine-cabinet-form" onSubmit={addItem}>
      <h3>Medicine details</h3>
      <label>Medicine name<input required maxLength={160} value={form.medicine_name} onChange={(event) => setForm({ ...form, medicine_name: event.target.value })} /></label>
      <div className="medicine-cabinet-form-row">
        <label>Strength<input maxLength={80} value={form.strength} onChange={(event) => setForm({ ...form, strength: event.target.value })} placeholder="e.g. 500 mg" /></label>
        <label>Expiry (MM/YYYY)<input required inputMode="numeric" pattern="(0[1-9]|1[0-2])/[0-9]{4}" placeholder="08/2027" value={form.expiry_date} onChange={(event) => setForm({ ...form, expiry_date: event.target.value })} /></label>
      </div>
      <div className="medicine-cabinet-form-row">
        <label>Quantity<input required type="number" min="1" max="500" step="1" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
        <label>Pack condition<select required value={form.pack_condition} onChange={(event) => setForm({ ...form, pack_condition: event.target.value })}>
          <option value="">Choose condition</option><option value="sealed">Sealed</option><option value="opened">Opened</option>
        </select></label>
      </div>
      <div className="medicine-cabinet-form-row">
        <label>Storage type<select required value={form.storage_type} onChange={(event) => setForm({ ...form, storage_type: event.target.value })}>
          <option value="">Choose storage</option><option value="ambient">Room temperature</option><option value="refrigerated">Refrigerated</option>
        </select></label>
        <label>Batch number<input maxLength={80} value={form.batch_number} onChange={(event) => setForm({ ...form, batch_number: event.target.value })} /></label>
      </div>
      <label className="medicine-cabinet-photo-field">Pack photo (optional)
        <input key={packPhotoInputKey} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={choosePackPhoto} aria-describedby="medicine-cabinet-photo-help" />
        <small id="medicine-cabinet-photo-help">JPEG, PNG, or WebP; up to 5 MB. Without photo consent or a configured encryption key, the image remains only a temporary preview.</small>
      </label>
      {packPhoto && <div className="medicine-cabinet-photo-preview">
        <img src={packPhoto.previewUrl} alt="Temporary local preview of the selected medicine pack" />
        <div><span>{packPhoto.mediaType} · {Math.max(1, Math.round(packPhoto.sizeBytes / 1024))} KB</span>
          <div className="medicine-cabinet-photo-actions">
            <button type="button" className="storefront-button secondary" onClick={() => void runLocalOcr()} disabled={!photoConsentGranted || !capabilities?.ocr_available || ocrBusy}>{ocrBusy ? 'Reading locally…' : 'Read label locally'}</button>
            <button type="button" className="storefront-button secondary" onClick={() => {
              setPackPhoto(null)
              setPackPhotoInputKey((current) => current + 1)
              setOcrText('')
            }}>Remove preview</button>
          </div>
        </div>
      </div>}
      {!capabilities?.ocr_available && packPhoto && <p className="medicine-cabinet-ocr-note" role="note">Local OCR is unavailable. The image was not processed; enter and verify all details manually.</p>}
      {ocrText && <div className="medicine-cabinet-ocr-result"><strong>{capabilities?.ocr_mode === 'mock_text' ? 'Mock OCR text · image not processed' : 'OCR draft · verify before entering'}</strong><textarea value={ocrText} readOnly rows={5} aria-label="Locally recognized label text" /><p>OCR can be incomplete or incorrect. It does not confirm medicine identity, strength, expiry, or safety.</p></div>}
      <fieldset className="medicine-cabinet-checks">
        <legend>Check the medicine label</legend>
        <label><input type="checkbox" checked={form.is_controlled} onChange={(event) => setForm({ ...form, is_controlled: event.target.checked })} /><span>Controlled medicine</span></label>
        <label><input type="checkbox" checked={form.is_injectable} onChange={(event) => setForm({ ...form, is_injectable: event.target.checked })} /><span>Injectable</span></label>
        <label><input type="checkbox" checked={form.prescription_required} onChange={(event) => setForm({ ...form, prescription_required: event.target.checked })} /><span>Prescription required</span></label>
      </fieldset>
      <div className="medicine-cabinet-form-actions">
        <button type="button" className="storefront-button secondary" onClick={() => {
          setFormOpen(false)
          setPackPhoto(null)
          setPackPhotoInputKey((current) => current + 1)
          setOcrText('')
        }} disabled={busy}>Cancel</button>
        <button type="submit" className="storefront-button" disabled={busy}>{offlineDemo ? busy ? 'Saving mock data…' : 'Save mock item' : busy ? 'Saving…' : 'Save to cabinet'}</button>
      </div>
    </form>}

    {loading ? <p role="status">Loading your cabinet…</p> : !consentGranted ? null : items.length === 0
      ? <div className="medicine-cabinet-empty"><strong>No medicines logged yet</strong><p>Add pack details to keep expiry information in one private place.</p></div>
      : <div className="medicine-cabinet-list">{items.map((item) => {
        const reasons = item.safety_check?.blocking_reasons || []
        const notices = item.safety_check?.notices || []
        const recallReason = reasonMessage(reasons, 'recalled_batch') || reasonMessage(reasons, 'recall_check_unavailable')
        return <article className="medicine-cabinet-item" key={item.id}>
          <div className="medicine-cabinet-item-header">
            <div><h3>{item.medicine_name}</h3><p>{item.strength || 'Strength not recorded'} · {item.expiry_month} · Qty {item.quantity ?? 'unknown'}</p></div>
            <span className={`medicine-cabinet-expiry medicine-cabinet-expiry-${item.status.toLowerCase().replaceAll(' ', '-')}`}>{item.status}</span>
          </div>
          <p className="medicine-cabinet-item-meta">{item.pack_condition || 'Pack condition not recorded'} · {item.storage_type || 'Storage not recorded'}{item.batch_number ? ` · Batch ${item.batch_number}` : ''}</p>
          <ul className="medicine-cabinet-checklist">
            <li className={item.pack_condition === 'sealed' ? 'passed' : 'blocked'}>Seal intact: {item.pack_condition === 'sealed' ? 'reported sealed' : item.pack_condition === 'opened' ? 'opened; not shareable' : 'not confirmed'}</li>
            <li className={item.status === 'OK' ? 'passed' : 'blocked'}>Expiry over six months away: {item.status === 'OK' ? 'yes' : 'no / review'}</li>
            <li className={recallReason ? 'blocked' : 'passed'}>Recall check: {recallReason || 'no match reported'}</li>
            <li className={item.prescription_required === true ? 'review' : item.prescription_required === false ? 'passed' : 'blocked'}>Prescription: {item.prescription_required === true ? 'pharmacist confirmation required' : item.prescription_required === false ? 'not flagged' : 'not confirmed'}</li>
          </ul>
          {notices.map((noticeItem) => <p className="medicine-cabinet-item-notice" key={noticeItem.code}>{noticeItem.message}</p>)}
          <div className="medicine-cabinet-item-footer">
            <span>{item.safety_check?.can_list ? 'Eligible for later review; not listed' : 'Not clear for sharing'}</span>
            {item.photo_available && <>
              <button type="button" className="storefront-link" onClick={() => void viewSavedPhoto(item)} disabled={!photoConsentGranted}>View saved photo</button>
              <button type="button" className="storefront-link" onClick={() => void removeSavedPhoto(item)} disabled={!photoConsentGranted}>Delete photo</button>
            </>}
            {photoConsentGranted && capabilities?.photo_storage_available && <label className="medicine-cabinet-attach-photo">
              {item.photo_available ? 'Replace photo' : 'Attach photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void attachPhotoToItem(item, event)} aria-label={`${item.photo_available ? 'Replace' : 'Attach'} photo for ${item.medicine_name}`} />
            </label>}
            <button type="button" className="storefront-link" onClick={() => void removeItem(item)}>Remove</button>
          </div>
          {savedPhoto?.itemId === item.id && <div className="medicine-cabinet-photo-preview saved">
            <img src={savedPhoto.url} alt={`Saved private pack photo for ${item.medicine_name}`} />
            <button type="button" className="storefront-link" onClick={() => setSavedPhoto(null)}>Close photo</button>
          </div>}
        </article>
      })}</div>}
  </section>
}
