// "…the name you can actually order" beside an enzyme (issue #69).
//
// The straightforward reading of #69 — "show the name from my FastDigest list" — turns out to be
// unbuildable as a RENAME. Measured over the 353-enzyme universe: 295 names are already the kit's
// own, and of the 58 that would change, ZERO could change without a collision, because the kit name
// is itself in the universe (we put the whole kit there deliberately). Renaming AccEBI to BamHI
// would mean one of the two entries disappearing from the list, and the user's instruction was that
// nothing may disappear.
//
// So the kit name is written NEXT to the REBASE one instead. AccEBI stays selectable and stays
// AccEBI; the row also says "= BamHI #505", which is the tube on the shelf. Nothing is lost, and
// the name that matters is on screen.

import { displayEnzymeName } from './enzymeDisplayName'
import { labStockNumber } from './labStockCatalog'

export default function EnzymeKitHint({ name }: { name: string }) {
  const kit = displayEnzymeName(name)
  const nr = labStockNumber(name) ?? labStockNumber(kit)
  // Nothing to add when this IS the kit's own name — the row would just repeat itself.
  const sameName = kit.toLowerCase() === name.toLowerCase()
  if (sameName) {
    return nr === undefined ? null : (
      <span
        style={hint}
        title={`FastDigest tube #${nr}`}
      >
        {' '}#{nr}
      </span>
    )
  }
  return (
    <span
      style={hint}
      title={
        nr === undefined
          ? `Isoschizomer of ${kit}`
          : `Isoschizomer of ${kit}; FastDigest tube #${nr}`
      }
    >
      {' '}= {kit}
      {nr === undefined ? '' : ` #${nr}`}
    </span>
  )
}

const hint: React.CSSProperties = { opacity: 0.5, fontSize: 11, whiteSpace: 'nowrap' }
