// One PCR of the plan checked in the Custom cloning window itself: the result of the PCR (gel, products, binding sites) is appended below the PCRs table, so that reading it is a scroll and not a change of window
// (30.11.2026: "scroll vs Fensterwechsel"). The result is the component of the PCR window (PcrResultPanel: ONE definition for every window that shows a PCR, #24); the PCR is asked as that window asks it by default
// (the exact 3' match and the mismatches it opens on, pcrWorkbench.ts), on the template the PLAN ran it on, with that template's own topology. What the PCR window has besides (other primers, the match, the
// mismatches, the topology to change) stays one click away: "Open in PCR window".
import { useEffect, useMemo, useRef } from 'react'
import { inSilicoPcr, type PcrPrimer } from '../pcr/inSilicoPcr'
import PcrResultPanel from '../pcr/PcrResultPanel'
import { MATCH_DEFAULT, MISMATCH_DEFAULT } from '../pcr/pcrWorkbench'
import { revealClearOfPinnedBars } from '../revealClearOfPinnedBars'

export default function PcrCheckSection({
  title,
  sequence,
  circular,
  primers,
  onClose,
  onOpenWindow,
}: {
  title: string
  /** The template the plan ran this PCR on, and its topology. */
  sequence: string
  circular: boolean
  /** The two primers of the PCR. Kept stable by the caller (the result is asked again when they change). */
  primers: PcrPrimer[]
  onClose: () => void
  onOpenWindow: () => void
}) {
  const result = useMemo(() => inSilicoPcr(sequence, circular, primers, { k: MATCH_DEFAULT, maxMismatches: MISMATCH_DEFAULT }), [sequence, circular, primers])
  const section = useRef<HTMLElement>(null)
  // appended at the bottom of the window and brought into view once, when it is appended: the check is read where it is, and nothing changes the window
  useEffect(() => {
    if (section.current) revealClearOfPinnedBars(section.current)
  }, [])
  return (
    <section ref={section} aria-label={title}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="bp3-button bp3-small" onClick={onOpenWindow} title="Opens this PCR in the PCR window, where the primers, the exact 3' match, the mismatches and the topology can be changed">
          Open in PCR window
        </button>
        <button type="button" className="bp3-button bp3-small" aria-label={`Close ${title}`} title="Close this PCR check" onClick={onClose}>
          ×
        </button>
      </div>
      <PcrResultPanel result={result} />
    </section>
  )
}
