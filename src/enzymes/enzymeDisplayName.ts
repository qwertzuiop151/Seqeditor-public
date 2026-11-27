// Which NAME to put in front of the user for a restriction enzyme (issue #69).
//
// An enzyme usually has several names — REBASE lists isoschizomers, and our universe carries them
// as separate entries, so the maps happily printed `AccEBI`, `UbaN13I` or `HapII` at a cut site.
// Those are the same cut as `BamHI` or `MspI`, but they are not names anyone here can order, look
// up on a shelf, or match against a protocol. The user asked for the name on HIS kit sheet
// whenever one exists.
//
// The resolution is deliberately CONSERVATIVE, because renaming an enzyme is a factual claim:
//
//   1. The enzyme is on the sheet → use the sheet's spelling. (Nothing is being claimed; this only
//      normalises case and spacing.)
//   2. Otherwise, look at the isoschizomers the LIBRARY asserts (`aliases`, i.e. REBASE) and keep
//      the ones the lab stocks. If they are all the same TUBE (one kit number), that tube's name is
//      unambiguous — use it. `AccEBI` → `BamHI`.
//   3. If the stocked isoschizomers sit on DIFFERENT tubes, keep the original name. `HapII` is an
//      isoschizomer of both MspI (592) and HpaII (570); those are two bottles that differ in
//      methylation sensitivity, and picking one would tell the user something we do not know.
//
// We never infer the relation ourselves from "same site + same offsets". That would also collapse
// enzymes the library does not call isoschizomers, and the difference between "REBASE says these
// are the same" and "they happen to cut in the same place" is exactly what must not be blurred.

import { getKnownEnzyme } from './enzymeData'
import { labStockNumber, labStockSpelling, labStockTubeNames } from './labStockCatalog'

const cache = new Map<string, string>()

function resolve(name: string): string {
  const own = labStockSpelling(name)
  if (own) return own

  const aliases = getKnownEnzyme(name)?.aliases ?? []
  const tubes = new Set<number>()
  for (const alias of aliases) {
    const nr = labStockNumber(alias)
    if (nr !== undefined) tubes.add(nr)
  }
  if (tubes.size !== 1) return name

  const [nr] = [...tubes]
  // Any name on the tube identifies it; take the sheet's first for a stable, deterministic choice.
  const tubeNames = labStockTubeNames(
    // labStockTubeNames takes a NAME, so reach the tube through the alias that resolved to it.
    aliases.find((a) => labStockNumber(a) === nr),
  )
  return tubeNames[0] ?? name
}

/**
 * The name to display for `name`: the lab's own spelling where that is unambiguous, else the name
 * unchanged. Pure and memoised — called once per cut site per render.
 */
export function displayEnzymeName(name: string): string {
  if (!name) return name
  const key = name.toLowerCase()
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const out = resolve(name)
  cache.set(key, out)
  return out
}

/** Test seam: drop the memo (the enzyme universe is static at runtime, so nothing else needs it). */
export function resetDisplayNameCache(): void {
  cache.clear()
}

/**
 * The value OVE's cut-site filter keys this enzyme under — i.e. what ticking it actually writes.
 *
 * IT IS THE TICKED NAME, AND NOTHING ELSE (2026-07-29, issue #82). This function is an
 * identity on purpose, and the identity is the requirement — do not "restore" a canonicalisation
 * here.
 *
 * It used to substitute the lab kit's spelling, which is how #69 was implemented in v1.22.0: ticking
 * `BbsI` stored `bpii` and every view then said BpiI. Two things were wrong with that. The visible
 * one: the enzyme panel checked the box by the ROW's own name, so BbsI's box could never go on while
 * BpiI's did — 58 of the 353 rows were unusable that way (measured). The one that decided it: once a
 * user has settled on a name, the app has no business renaming it. The user annotates a feature
 * "BbsI recognition site", and a map that then labels the same cut BpiI has two names for one thing
 * in one document.
 *
 * #69 is still served, as an ANNOTATION rather than a substitution: `<EnzymeKitHint>` writes
 * "= BpiI #580" beside the name in the enzyme list, `enzymeNameWithKitNumber` puts the tube number in
 * the digest windows, and `enzymeNote` puts it in OVE's own cut-site dialog. The tube is always one
 * glance away; the name the user chose never changes.
 *
 * Kept as a named seam rather than inlined so that "the value ticking writes" and "the value the
 * checkbox reads" remain provably the same expression — that they had drifted apart is what #82 was.
 */
export function enzymeFilterValue(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * The enzyme's name WITH its tube number from the lab's kit sheet, as plain text — "BamHI #505", or
 * "AccEBI (BamHI #505)" when the entry is an isoschizomer listed under another name.
 *
 * Why plain text and not `<EnzymeKitHint>` (2026-07-28: "in the digest windows, the name
 * should include the number from my list"): the digest windows name enzymes inside an SVG gel label
 * and inside table cells that also carry methylation badges, so a component is not usable in every
 * one of those places. This is the same information the badge shows, in a form any of them can take.
 * Returns the name unchanged when the enzyme is not in the kit — an invented number would be worse
 * than none.
 */
export function enzymeNameWithKitNumber(name: string): string {
  if (!name) return name
  const kit = displayEnzymeName(name)
  const nr = labStockNumber(name) ?? labStockNumber(kit)
  if (nr === undefined) return name
  return kit.toLowerCase() === name.toLowerCase() ? `${name} #${nr}` : `${name} (${kit} #${nr})`
}
