// The mini switch of a Gibson junction (issue #241): on which of the two neighbouring amplicons the overlap sits, that is, whose primer carries it as its 5' tail. An amplicon whose primer carries no tail can be reused as it is. Two small buttons side by side, labelled by the two amplicons (PCR 1 | PCR 2); the pressed one carries the
// overlap. The same component stands in the title line of the junction row in the plan and in the card of the junction under the ring.
import { segmentButtonClass } from '../../ui/segmentButton'
import { CHROME_MUTED } from '../../ui/chromeColors'
import type { Junction } from './cloningTypes'

const CHOSEN = '#e4a15c'
const iconButton = 'bp3-button bp3-minimal bp3-small'

export default function OverlapSideSwitch({
  junction,
  leftLabel,
  rightLabel,
  chosen,
  onChoose,
}: {
  /** What the plan made at this junction (`overlapOn`, `canBeOn`), or only the side that was chosen where the plan failed. */
  junction: Pick<Junction, 'overlapOn' | 'canBeOn'>
  leftLabel: string
  rightLabel: string
  /** The side the user fixed (undefined: the plan chose it). */
  chosen: 'left' | 'right' | undefined
  onChoose: (side: 'left' | 'right' | null) => void
}) {
  if (!junction.overlapOn) return null
  const labels = { left: leftLabel, right: rightLabel }
  return (
    <span role="radiogroup" aria-label="Amplicon that carries the overlap" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: CHROME_MUTED, fontSize: 12 }}>
      <span>Overlap on</span>
      <span className="bp3-button-group bp3-small">
        {(['left', 'right'] as const).map((side) => {
          const on = junction.overlapOn === side
          const open = !junction.canBeOn || junction.canBeOn.includes(side)
          return (
            <button
              key={side}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!on && !open}
              className={segmentButtonClass(on)}
              style={{ borderColor: on && chosen ? CHOSEN : undefined }}
              title={on ? `The overlap is on the primer of ${labels[side]}` : open ? `Put the overlap on the primer of ${labels[side]}` : `The overlap cannot be on the primer of ${labels[side]} here`}
              onClick={() => {
                if (!on) onChoose(side)
              }}
            >
              {labels[side]}
            </button>
          )
        })}
      </span>
      {chosen && (
        <button type="button" className={iconButton} aria-label="Release the chosen overlap side" title="Let the plan choose the side of this overlap again" onClick={() => onChoose(null)}>
          ×
        </button>
      )}
    </span>
  )
}
