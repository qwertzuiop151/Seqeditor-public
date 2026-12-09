// Circular / linear for a tool window — ONE control, because the answer to "is this a plasmid?"
// has to be the same wherever it is asked.
//
// The app cannot be told the topology reliably: a construct's circular flag is lost or wrong often
// enough that trusting it produced two separate bug reports. Issue #74, the digest simulating a
// plasmid as linear (one cut → two bands instead of one), and issue #66, the PCR check drawing ONE
// gel lane where two products exist — measured on the real case, pDC126f.gb with oDC204 + oDC205:
// as circular the pair makes 2 amplicons (960 bp off-target + 8749 bp whole-plasmid), as linear
// only the 960 bp one survives, because the whole-plasmid product is exactly the one that has to
// wrap the origin. The file says `linear` in its LOCUS line; the molecule on the bench is a plasmid.
//
// So the rule set for the digest applies to every such tool: ALWAYS start circular, and let
// linear be an explicit choice, never a silent default inherited from the file.
//
// R61 (UI prototype 28.11.2026): the chosen topology is pressed, not blue; blue is the one next step of a module.
import { segmentButtonClass } from '../ui/segmentButton'

export default function TopologyToggle({
  circular,
  onChange,
  circularHint,
  linearHint,
  dataTour,
}: {
  /** The `data-tour` value of the switch when a tour step points at it (src/tour/tourDefs.ts). */
  dataTour?: string
  circular: boolean
  onChange: (circular: boolean) => void
  /** What being circular means for THIS tool, e.g. "one cut → one fragment". */
  circularHint: string
  linearHint: string
}) {
  return (
    <span data-tour={dataTour} style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <span style={{ opacity: 0.6, fontSize: 12 }}>Topology:</span>
      <button
        type="button"
        className={segmentButtonClass(circular)}
        title={circularHint}
        onClick={() => onChange(true)}
      >
        Circular
      </button>
      <button
        type="button"
        className={segmentButtonClass(!circular)}
        title={linearHint}
        onClick={() => onChange(false)}
      >
        Linear
      </button>
    </span>
  )
}
