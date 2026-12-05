import { useCallback, useEffect, useRef, useState } from 'react'

export default function MedicineLabelInformation({ information, medicineName }) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef(null)
  const closeRef = useRef(null)
  const sections = [
    ['Uses stated in the label', information?.uses],
    ['Precautions', information?.precautions],
    ['Possible side effects', information?.side_effects],
  ]
  const howToUse = 'Read the exact manufacturer leaflet and follow your pharmacist or clinician’s directions. This app does not provide dosage or treatment instructions.'

  const closeDialog = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return undefined
    closeRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape') closeDialog()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [closeDialog, open])

  return <div className="medicine-label-trigger">
    <button ref={triggerRef} type="button" className="medicine-label-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>Medicine information</button>
    {open && <div className="medicine-label-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) closeDialog()
    }}>
      <section className="medicine-label-dialog" role="dialog" aria-modal="true" aria-labelledby="medicine-label-title">
        <div className="medicine-label-heading">
          <div>
            <span className="medicine-label-eyebrow">PHARMACIST-REVIEWED LABEL SUMMARY</span>
            <h2 id="medicine-label-title">{medicineName}</h2>
          </div>
          <button ref={closeRef} type="button" className="medicine-label-close" aria-label="Close medicine information" onClick={closeDialog}>Close</button>
        </div>
        {information
          ? <>
            <p className="medicine-label-disclaimer">Reviewed by a responsible pharmacist on {information.reviewed_at.slice(0, 10)}. The app does not independently verify pharmacist credentials or manufacturer authenticity.</p>
            <div className="medicine-label-sections">
              {sections.map(([title, text]) => <section className="medicine-label-section" key={title}>
                <h3>{title}</h3>
                <ul>{text.split(/\r?\n/).map((point) => point.trim().replace(/^[-*•]\s*/, '')).filter(Boolean).map((point, index) => <li key={`${title}-${index}`}>{point}</li>)}</ul>
              </section>)}
              <section className="medicine-label-section">
                <h3>How to use</h3>
                <ul><li>{howToUse}</li></ul>
              </section>
            </div>
            <a className="medicine-label-source" href={information.source_url} target="_blank" rel="noopener noreferrer">Open manufacturer insert: {information.source_title}</a>
            <p className="medicine-label-footnote">Information is not personal medical advice. Confirm the exact product leaflet and consult a pharmacist or clinician.</p>
          </>
          : <>
            <p className="medicine-label-info-empty">No pharmacist-reviewed manufacturer-label information is available for this listing yet. Ask a pharmacist for guidance.</p>
            <div className="medicine-label-sections medicine-label-sections-single">
              <section className="medicine-label-section">
                <h3>How to use</h3>
                <ul><li>{howToUse}</li></ul>
              </section>
            </div>
          </>}
      </section>
    </div>}
  </div>
}
