import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from './lib/api'
import './ClinicVerificationApplication.css'

const maximumDocumentBytes = 10 * 1024 * 1024
const acceptedMediaTypes = new Set(['application/pdf', 'image/jpeg', 'image/png'])

const emptyApplication = {
  business_type: 'pharmacy',
  legal_name: '',
  license_number: '',
  license_expires_on: '',
}

function formatBytes(bytes) {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function ClinicVerificationApplication() {
  const [enabled, setEnabled] = useState(null)
  const [offlineDemo, setOfflineDemo] = useState(false)
  const [application, setApplication] = useState(null)
  const [form, setForm] = useState(emptyApplication)
  const [evidence, setEvidence] = useState(null)
  const [fileInputKey, setFileInputKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    try {
      const featureResponse = await apiRequest('/api/features')
      setOfflineDemo(featureResponse.offline_demo === true)
      setError('')
      if (typeof featureResponse.features?.clinic_verification_mock !== 'boolean') {
        throw new Error('The server returned invalid clinic verification feature status.')
      }
      const isEnabled = featureResponse.features.clinic_verification_mock
      setEnabled(isEnabled)
      if (!isEnabled) {
        setApplication(null)
        return
      }
      const response = await apiRequest('/api/storefront/verification')
      if (response.is_mock !== true || (response.application !== null && typeof response.application !== 'object')) {
        throw new Error('The server returned an invalid mock verification response.')
      }
      setApplication(response.application)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load clinic verification status.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  function chooseEvidence(event) {
    const file = event.target.files?.[0]
    setEvidence(null)
    setError('')
    if (!file) return
    if (!acceptedMediaTypes.has(file.type)) {
      setError('Choose a PDF, JPEG, or PNG file for the mock evidence record.')
      event.target.value = ''
      return
    }
    if (file.size < 1 || file.size > maximumDocumentBytes) {
      setError('Mock evidence metadata must describe a non-empty file no larger than 10 MB.')
      event.target.value = ''
      return
    }
    setEvidence({ mediaType: file.type, sizeBytes: file.size })
  }

  async function submitApplication(event) {
    event.preventDefault()
    if (!evidence) {
      setError('Select a file so the mock workflow can capture its type and size metadata.')
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const response = await apiRequest('/api/storefront/verification', {
        method: 'POST',
        body: {
          ...form,
          legal_name: form.legal_name.trim(),
          license_number: form.license_number.trim(),
          document_media_type: evidence.mediaType,
          document_size_bytes: evidence.sizeBytes,
        },
      })
      if (response.is_mock !== true || !response.application) {
        throw new Error('The server returned an invalid mock verification result.')
      }
      setApplication(response.application)
      setEvidence(null)
      setFileInputKey((current) => current + 1)
      setForm(emptyApplication)
      setMessage('Mock application submitted. No license document was uploaded or stored.')
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit the mock application.')
    } finally {
      setSaving(false)
    }
  }

  const canResubmit = application?.status === 'mock_rejected'

  return <section className="clinic-verification-panel" aria-labelledby="clinic-verification-title">
    <div className="clinic-verification-heading">
      <div>
        <p className="storefront-eyebrow">DEVELOPMENT MOCK ONLY</p>
        <h2 id="clinic-verification-title">Clinic or pharmacy verification</h2>
        <p>Submit license details for an admin workflow demonstration.</p>
      </div>
      <button type="button" className="storefront-button secondary" onClick={() => { setError(''); void refresh() }} disabled={loading}>
        {loading ? 'Loading...' : 'Refresh'}
      </button>
    </div>

    <div className="clinic-verification-warning" role="note">
      <strong>This is not a license check.</strong>
      <p>The selected file never leaves this browser. Only its MIME type and size are sent; no image, PDF, filename, or document bytes are uploaded or retained. Mock approval does not verify a real clinic or pharmacy and does not enable public listings or medicine sharing.</p>
    </div>
    {offlineDemo && <p className="clinic-verification-muted" role="note">MOCK DEMO ONLY. Submissions are synthetic and saved only on this device. They do not verify a real license or upload the selected file.</p>}

    {error && <p className="storefront-alert error" role="alert">{error}</p>}
    {message && <p className="storefront-alert" role="status">{message}</p>}
    {loading && <p className="storefront-profile-loading" role="status">Loading verification status...</p>}
    {enabled === false && <p className="clinic-verification-muted">Enable <code>FEATURE_CLINIC_VERIFICATION_MOCK</code> in a local development API to try this workflow.</p>}

    {enabled && application && <div className={`clinic-verification-status status-${application.status}`}>
      <strong>{application.status === 'submitted' ? 'Mock application submitted' : application.status === 'mock_approved' ? 'Mock approved - not verified' : 'Mock application rejected'}</strong>
      <span>{application.legal_name} | License ending {application.license_number.slice(-4) || 'unknown'} | Evidence metadata: {application.document_media_type}, {formatBytes(application.document_size_bytes)}</span>
      {application.review_note && <p>Admin note: {application.review_note}</p>}
      {application.mock_document_ref && <small>Mock evidence reference: {application.mock_document_ref}</small>}
    </div>}

    {enabled && (!application || canResubmit) && <form className="clinic-verification-form" onSubmit={submitApplication}>
      <label>Business type
        <select value={form.business_type} onChange={(event) => setForm({ ...form, business_type: event.target.value })}>
          <option value="pharmacy">Pharmacy</option>
          <option value="clinic">Clinic</option>
        </select>
      </label>
      <label>Legal business name
        <input required maxLength="160" value={form.legal_name} onChange={(event) => setForm({ ...form, legal_name: event.target.value })} />
      </label>
      <label>License number
        <input required maxLength="80" autoComplete="off" value={form.license_number} onChange={(event) => setForm({ ...form, license_number: event.target.value })} />
      </label>
      <label>License expiry date
        <input required type="date" value={form.license_expires_on} onChange={(event) => setForm({ ...form, license_expires_on: event.target.value })} />
      </label>
      <label className="clinic-verification-file">Select a sample evidence file
        <input key={fileInputKey} required type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={chooseEvidence} />
        <small>{evidence ? `Metadata only: ${evidence.mediaType}, ${formatBytes(evidence.sizeBytes)}` : 'PDF, JPEG or PNG; up to 10 MB. File contents are not sent.'}</small>
      </label>
      <button className="storefront-button" type="submit" disabled={saving || !evidence}>{saving ? 'Submitting...' : canResubmit ? 'Resubmit mock application' : 'Submit mock application'}</button>
    </form>}
  </section>
}

export default ClinicVerificationApplication
