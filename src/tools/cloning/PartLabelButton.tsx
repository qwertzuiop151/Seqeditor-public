// The label of a part in an overview (PCR 1, PCR 2 ...) as a small button: its tooltip is the full name of the part, a click picks the part on the ring, and its card, the detail window, shows the name, the source and
// the controls of the part (his wish of 08.12.2026: the real name only in the detail window, when clicked). One component for the title of a junction row, the heading of a junction card and the section Steps (#57).
export default function PartLabelButton({ label, name, onPick }: { label: string; name: string; onPick: () => void }) {
  return (
    <button type="button" className="bp3-button bp3-small" aria-label={`${label}: ${name}`} title={name} onClick={onPick}>
      {label}
    </button>
  )
}
