import { useEffect, useState } from 'react'
import { loadFeatureFlags } from './lib/featureFlags'
import { isLocalDemoBuild } from './lib/localDemoMode'

const featureCatalog = [
  {
    id: 'ai_chat',
    requires: ['ai_chat', 'claude_catalog_match'],
    audiences: ['customer'],
    title: 'AI catalog assistant',
    readiness: 'Partial',
    details: 'Catalog-only product matching is available with explicit consent; live Claude configuration is required.',
    customerTarget: 'ai-assistant',
  },
  {
    id: 'prescription_scan',
    audiences: ['customer', 'store'],
    title: 'Prescription upload and review',
    readiness: 'Synthetic testing only',
    details: 'Development and allowlisted staging can simulate this workflow with test records. No mock decision verifies a pharmacist or authorizes dispensing; production routes are disabled.',
    customerTarget: 'prescription-scan',
  },
  {
    id: 'medication_reminders',
    audiences: ['customer'],
    title: 'Dose reminders and refills',
    readiness: 'Partial',
    details: 'Dose tracking is in-app. Cabinet expiry alerts appear when opened; background delivery, SMS and remote push are not configured.',
    customerTarget: 'dose-reminders',
  },
  {
    id: 'medical_reports',
    audiences: ['customer'],
    title: 'Medical report transcription',
    readiness: 'Partial',
    details: 'Capture and confirmation exist; trends, sharing and provider validation remain incomplete.',
    customerTarget: 'medical-reports',
  },
  {
    id: 'interaction_checker',
    audiences: ['customer'],
    title: 'Interaction checker',
    readiness: 'Partial',
    details: 'The screen is available, but a licensed interaction database is not configured.',
    customerTarget: 'interaction-checker',
  },
  {
    id: 'symptom_check',
    audiences: ['customer'],
    title: 'Rule-based symptom check',
    readiness: 'Partial',
    details: 'A configured question flow exists; clinical review and full outcomes are still required.',
    customerTarget: 'symptom-check',
  },
  {
    id: 'family_profiles',
    audiences: ['customer'],
    title: 'Family profiles and allergy guard',
    readiness: 'Partial',
    details: 'Profile storage exists; profile switching and complete checkout checks are unfinished.',
  },
  {
    id: 'alternatives',
    audiences: ['customer'],
    title: 'Catalog alternatives',
    readiness: 'Partial',
    details: 'Matching is incomplete; never substitute a prescribed product automatically.',
  },
  {
    id: 'health_tracker',
    audiences: ['customer'],
    title: 'Health tracker',
    readiness: 'API scaffold',
    details: 'Reading storage exists; charts, insights and doctor sharing are not complete.',
  },
  {
    id: 'care_access',
    audiences: ['customer'],
    title: 'Care access',
    readiness: 'Scaffold',
    details: 'No doctor consultation booking provider is connected.',
  },
  {
    id: 'emergency_card',
    audiences: ['customer'],
    title: 'Emergency card',
    readiness: 'API scaffold',
    details: 'Storage exists; customer sharing and lock-screen workflows are not complete.',
  },
  {
    id: 'medicine_cabinet',
    requires: ['medicine_cabinet'],
    audiences: ['customer'],
    title: 'Medicine cabinet and safety assessment',
    readiness: 'Partial',
    details: 'Private manual logging and expiry assessment are available. Optional photos use encrypted API storage after separate consent; local Tesseract OCR is an untrusted text draft only. SMS/push and sharing are unavailable.',
  },
  {
    id: 'medicine_recall_admin',
    requires: ['medicine_recall_admin'],
    audiences: ['store'],
    title: 'Medicine recall registry',
    readiness: 'Partial',
    details: 'Manual recall records and audit history are available; an authoritative live recall feed is not configured.',
  },
  {
    id: 'clinic_verification_mock',
    requires: ['clinic_verification_mock'],
    audiences: ['store'],
    title: 'Clinic and pharmacy verification',
    readiness: 'Synthetic testing only',
    details: 'Metadata-only submission and mock admin review are available in development and allowlisted staging; this does not verify a license or authorize listings.',
  },
  {
    id: 'caregiver_alerts',
    audiences: ['customer'],
    title: 'Caregiver alerts',
    readiness: 'API scaffold',
    details: 'Invite and revoke APIs exist; the full acceptance and alert workflow is incomplete.',
  },
  {
    id: 'owner_insights',
    audiences: ['store'],
    title: 'Store owner insights',
    readiness: 'Partial',
    details: 'Deterministic insight endpoints exist; the complete dashboard and supplier workflow are incomplete.',
  },
  {
    id: 'optional_extras',
    audiences: ['customer'],
    title: 'Optional health extras',
    readiness: 'Scaffold',
    details: 'Provider integrations for consults, vaccines, wearables, insurance and cold-chain are not configured.',
  },
  {
    id: 'agent_platform',
    audiences: ['customer', 'store'],
    title: 'Agent platform',
    readiness: 'Partial',
    details: 'Workflow and approval foundations exist; production MCP authorization and telemetry are incomplete.',
    customerTarget: 'agent-platform',
  },
  {
    id: 'availability_agent',
    audiences: ['customer', 'store'],
    title: 'Availability agent',
    readiness: 'Partial',
    details: 'Catalog availability foundations exist; partner stock and back-in-stock integrations are not configured.',
  },
  {
    id: 'concierge_agent',
    requires: ['agent_platform', 'concierge_agent'],
    audiences: ['customer', 'store'],
    title: 'Concierge plans',
    readiness: 'Partial',
    details: 'Approval-plan UI exists; allergy checks and action execution are incomplete.',
  },
  {
    id: 'rag_answers',
    audiences: ['customer', 'store'],
    title: 'Answers with trusted sources',
    readiness: 'Partial',
    details: 'Retrieval foundations exist; verified ingestion, reranking and source cards are incomplete.',
  },
  {
    id: 'order_recovery_agent',
    audiences: ['customer', 'store'],
    title: 'Order recovery',
    readiness: 'Partial',
    details: 'Recovery proposals exist; courier, slot-change and refund integrations are not configured.',
  },
  {
    id: 'pharmacist_copilot',
    audiences: ['store'],
    title: 'Pharmacist copilot',
    readiness: 'Partial',
    details: 'The prescription queue is available; automated summaries and source links are incomplete.',
  },
  {
    id: 'agent_evals',
    audiences: ['store'],
    title: 'Agent evaluation and rollout',
    readiness: 'Scaffold',
    details: 'Metrics and kill-switch APIs exist; golden evaluations and a rollout dashboard are incomplete.',
  },
  {
    id: 'advanced_security',
    audiences: ['store'],
    title: 'Advanced security controls',
    readiness: 'Partial',
    details: 'Optional controls exist; MFA enrollment and distributed rate limiting are not implemented.',
  },
]

export function FeatureAvailabilityGrid({ audience, features: providedFeatures, error: providedError = '' }) {
  const localDemoBuild = isLocalDemoBuild()
  const hasProvidedFeatures = providedFeatures !== undefined
  const [loadedFeatures, setLoadedFeatures] = useState(null)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    if (hasProvidedFeatures) return undefined
    let active = true
    loadFeatureFlags().then((result) => {
      if (active) setLoadedFeatures(result)
    }).catch((cause) => {
      if (active) setLoadError(cause instanceof Error ? cause.message : 'Feature availability could not be loaded.')
    })
    return () => { active = false }
  }, [hasProvidedFeatures])

  const features = hasProvidedFeatures ? providedFeatures : loadedFeatures
  const error = hasProvidedFeatures ? providedError : loadError
  const visibleFeatures = featureCatalog.filter((feature) => feature.audiences.includes(audience))

  return <>
    {error && <p className="feature-availability-error" role="alert">{error} Feature states are unavailable; no features were enabled.</p>}
    <div className="feature-availability-grid">
      {visibleFeatures.map((feature) => {
        const requiredFlags = feature.requires || [feature.id]
        const enabled = features !== null && features !== undefined
          && requiredFlags.every((flag) => features[flag] === true)
        const state = error ? 'unavailable' : features === null ? 'checking' : enabled ? 'enabled' : 'disabled'
        const stateLabel = {
          unavailable: 'Status unavailable',
          checking: 'Checking',
          enabled: localDemoBuild ? 'Mock flow on' : 'Flag on',
          disabled: localDemoBuild ? 'Mock flow unavailable' : 'Flag off',
        }[state]

        return <article className="feature-availability-card" key={`${audience}-${feature.id}`}>
          <div className="feature-availability-card-heading">
            <h3>{feature.title}</h3>
            <span className="feature-availability-readiness">{feature.readiness}</span>
          </div>
          <span className={`feature-availability-state state-${state}`}>{stateLabel}</span>
          <p>{feature.details}</p>
          {enabled && audience === 'customer' && feature.customerTarget && <a className="feature-availability-open" href={`#${feature.customerTarget}`}>Open feature</a>}
        </article>
      })}
    </div>
    <p className="feature-availability-footnote">{localDemoBuild
      ? 'Mock flags only expose local UI and synthetic responses. They do not contact providers, enable clinical services, or make a feature production-ready.'
      : 'Feature flags are read-only here and remain controlled by the backend environment. A flag being on does not confirm that an external provider or clinical review is configured.'}</p>
  </>
}

export function StoreFeatureAvailability() {
  return <section className="storefront-advanced-care feature-availability-page" aria-labelledby="store-feature-availability-title">
    <div>
      <p className="storefront-eyebrow">STORE FEATURE STATUS</p>
      <h2 id="store-feature-availability-title">Feature availability and readiness</h2>
      <p>Review the pharmacy-facing features, their server-side flag state, and what still needs configuration before use.</p>
    </div>
    <FeatureAvailabilityGrid audience="store" />
  </section>
}
