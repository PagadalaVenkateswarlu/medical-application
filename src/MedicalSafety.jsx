import './MedicalSafety.css'

export function MedicalDisclaimer() {
  return <p className="medical-disclaimer" role="note">
    Guidance only, not medical advice
  </p>
}

export function TalkToPharmacist({ onClick, disabled = false }) {
  return <button
    className="medical-pharmacist-button"
    type="button"
    disabled={disabled || typeof onClick !== 'function'}
    onClick={onClick}
  >
    Talk to a pharmacist
  </button>
}
