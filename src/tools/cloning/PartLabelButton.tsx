// The label of a part in an overview (PCR 1, PCR 2 ...) as a small button: its tooltip is the full name of the part, a click picks the part on the ring, and its card, the detail window, shows the name, the source and
// the controls of the part (his wish of 08.12.2026: the real name only in the detail window, when clicked). One component for the title of a junction row, the heading of a junction card, the section Steps and the
// table of the PCRs (#57).
import { CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { requestPickPart } from './pickRequest'

export default function PartLabelButton({ label, name, onPick }: { label: string; name: string; onPick: () => void }) {
  return (
    <button type="button" className="bp3-button bp3-small" aria-label={`${label}: ${name}`} title={name} onClick={onPick}>
      {label}
    </button>
  )
}

const tubeLabelStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: 24,
  padding: '0 8px',
  borderRadius: 12,
  border: `1px solid ${CHROME_MUTED}`,
  background: 'rgba(159,178,200,0.12)',
  fontWeight: 700,
  fontSize: 12,
  color: CHROME_TEXT,
} as const

/** A part told by its label: a click on it picks the part (its tooltip is the full name). The linear product of an earlier tube is a plain label, there is no part to pick. */
export function PartLabel({ label, title, partId }: { label: string; title?: string; partId: string | null }) {
  return partId ? (
    <PartLabelButton label={label} name={title ?? label} onPick={() => requestPickPart(partId)} />
  ) : (
    <span style={tubeLabelStyle} title={title}>
      {label}
    </span>
  )
}
