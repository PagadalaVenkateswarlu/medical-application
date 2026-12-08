import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from './lib/api'

function formatTimestamp(value) {
  if (!value) return 'Not recorded'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('en-IN')
}

export default function ClinicVerificationAdmin() {
  const [enabled, setEnabled] = useState(null)
  const [items, setItems] = useState([])
  const [auditItems, setAuditItems] = useState([])
  const [statusFilter, setStatusFilter] = useState('submitted')
  const [reviewNotes, setReviewNotes] = useState({})
  const [loading, setLoading] = useState(true)
  const [busyStoreId, setBusyStoreId] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const featureResponse = await apiRequest('/api/features')
      setError('')
      if (typeof featureResponse.features?.clinic_verification_mock !== 'boolean') {
        throw new Error('The server returned invalid clinic verification feature status.')
      }
      const isEnabled = featureResponse.features.clinic_verification_mock
      setEnabled(isEnabled)
      if (!isEnabled) {
        setItems([])
        setAuditItems([])
        return
      }
      const [applications, audit] = await Promise.all([
        apiRequest(`/api/admin/clinic-verifications?status=${encodeURIComponent(statusFilter)}&limit=100`),
        apiRequest('/api/admin/clinic-verification-audit?limit=100'),
      ])
      if (applications.is_mock !== true || audit.is_mock !== true || !Array.isArray(applications.items) || !Array.isArray(audit.items)) {
        throw new Error('The server returned invalid mock clinic verification data.')
      }
      setItems(applications.items)
      setAuditItems(audit.items)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load clinic verification applications.')
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  async function review(application, status) {
    const reviewNote = reviewNotes[application.store_id]?.trim() || null
    if (status === 'mock_rejected' && !reviewNote) {
      setError('Enter a reason before rejecting a mock application.')
      return
    }
    setBusyStoreId(application.store_id)
    setError('')
    setNotice('')
    try {
      const response = await apiRequest(`/api/admin/clinic-verifications/${encodeURIComponent(application.store_id)}`, {
        method: 'PUT',
        body: { status, review_note: reviewNote },
      })
      if (response.is_mock !== true || response.application?.status !== status) {
        throw new Error('The server returned an invalid mock review result.')
      }
      setNotice(`Mock decision recorded: ${status === 'mock_approved' ? 'approved - not verified' : 'rejected'}.`)
      await load()
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not record the mock review decision.')
    } finally {
      setBusyStoreId(null)
    }
  }

  return <section className="platform-admin-section clinic-verification-admin" aria-labelledby="clinic-verification-admin-title">
    <div className="platform-admin-section-title">
      <div>
        <h2 id="clinic-verification-admin-title">Clinic and pharmacy verification (mock)</h2>
        <p>Development-only application queue; these decisions do not verify licensing.</p>
      </div>
      <button className="secondary-button" type="button" onClick={() => { setLoading(true); setError(''); void load() }} disabled={loading}>Refresh applications</button>
    </div>
    <div className="platform-admin-warning">
      <strong>Mock review only</strong>
      <p>Only license metadata is stored. The API never receives a document file. A mock approval is not regulatory verification and must not be used to authorize medicine listings, sharing, or transfers.</p>
    </div>
    {error && <p className="auth-alert auth-alert-error" role="alert">{error}</p>}
    {notice && <p className="auth-alert" role="status">{notice}</p>}
    {enabled === false && <div className="platform-admin-empty">
      <strong>Mock clinic verification is disabled</strong>
      <p>Enable <code>FEATURE_CLINIC_VERIFICATION_MOCK</code> in a local development API to use this queue.</p>
    </div>}
    {enabled && <>
      <label className="clinic-verification-filter">Application status
        <select value={statusFilter} onChange={(event) => { setLoading(true); setStatusFilter(event.target.value) }}>
          <option value="submitted">Submitted</option>
          <option value="mock_approved">Mock approved</option>
          <option value="mock_rejected">Mock rejected</option>
          <option value="all">All</option>
        </select>
      </label>
      {loading ? <p className="platform-admin-loading" role="status">Loading applications...</p> : items.length === 0
        ? <div className="platform-admin-empty"><strong>No applications in this view</strong></div>
        : <div className="clinic-verification-records">{items.map((application) => <article className="clinic-verification-record" key={application.store_id}>
          <div className="platform-admin-record-top">
            <div>
              <span className="platform-admin-status">{application.status.replaceAll('_', ' ')}</span>
              <h3>{application.legal_name}</h3>
            </div>
            <span className="clinic-verification-mock-badge">MOCK</span>
          </div>
          <dl className="platform-admin-details clinic-verification-details">
            <div><dt>Business</dt><dd>{application.business_type}</dd></div>
            <div><dt>License number</dt><dd>{application.license_number}</dd></div>
            <div><dt>License expiry</dt><dd>{application.license_expires_on}</dd></div>
            <div><dt>Evidence metadata</dt><dd>{application.document_media_type}, {Math.max(1, Math.round(application.document_size_bytes / 1024))} KB</dd></div>
            <div><dt>Submitted</dt><dd>{formatTimestamp(application.submitted_at)}</dd></div>
            <div><dt>Store reference</dt><dd>{application.store_id}</dd></div>
          </dl>
          {application.review_note && <p className="clinic-verification-admin-note">Previous mock note: {application.review_note}</p>}
          {application.status === 'submitted' && <div className="clinic-verification-review-actions">
            <label>Review note
              <textarea rows="2" maxLength="500" value={reviewNotes[application.store_id] || ''} onChange={(event) => setReviewNotes({ ...reviewNotes, [application.store_id]: event.target.value })} />
            </label>
            <div>
              <button className="secondary-button" type="button" disabled={busyStoreId === application.store_id} onClick={() => void review(application, 'mock_rejected')}>Mock reject</button>
              <button className="primary-button" type="button" disabled={busyStoreId === application.store_id} onClick={() => void review(application, 'mock_approved')}>{busyStoreId === application.store_id ? 'Saving...' : 'Mock approve'}</button>
            </div>
          </div>}
        </article>)}</div>}
      <div className="clinic-verification-audit">
        <h3>Recent mock verification audit activity</h3>
        {auditItems.length === 0 ? <p className="platform-admin-loading">No audit events yet.</p> : auditItems.map((event) => <div className="clinic-verification-audit-row" key={event.id}>
          <strong>{event.action.replaceAll('_', ' ')}</strong>
          <span>Store {event.store_id} | actor {event.actor_uid}</span>
          <small>{formatTimestamp(event.created_at)}</small>
        </div>)}
      </div>
    </>}
  </section>
}
