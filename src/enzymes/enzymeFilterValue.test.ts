// Issue #82, in two parts:
//   1. ticking an enzyme must tick THAT row — the value written and the value read back are one
//      function, not two hand-kept expressions of the same idea, and
//   2. that value is the name the user TICKED. Not the lab kit's name for the same tube.
//
// Part 2 INVERTS what v1.22.0 asserted here (ticking BbsI stored `bpii`, the first reading of issue
// #69). Revised on 2026-07-29: a user settles on an enzyme and keeps working with it, so a
// feature annotated "BbsI recognition site" may not sit under a cut the map calls BpiI. The tube's
// name is still one glance away — as an annotation beside the name, never as a replacement of it.
// The assertion is kept and turned around rather than deleted, so the old behaviour cannot quietly
// come back as someone's "fix" for #69.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getAllEnzymes } from './enzymeData'
import { displayEnzymeName, enzymeFilterValue } from './enzymeDisplayName'
import { enzymeNote } from './enzymeNoteBridge'

describe('enzymeFilterValue', () => {
  it('is the TICKED name, never the kit substitute', () => {
    expect(enzymeFilterValue('BbsI')).toBe('bbsi')
    expect(enzymeFilterValue('BpiI')).toBe('bpii')
    // The two are the same tube, and the app still knows that — it just does not act on it here.
    expect(displayEnzymeName('BbsI')).toBe('BpiI')
    expect(enzymeFilterValue('BbsI')).not.toBe(displayEnzymeName('BbsI').toLowerCase())
  })

  it('every row in the list resolves to its own row', () => {
    // The write side and the read side agree for ALL 353 rows, not just the reported one. Under the
    // old canonicalisation 58 of them disagreed, and their checkboxes could never be ticked.
    const universe = getAllEnzymes()
    const mismatched = universe.filter((e) => enzymeFilterValue(e.name) !== e.value)
    expect(mismatched.map((e) => e.name)).toEqual([])
  })

  it('leaves the kit number reachable as an ANNOTATION on the same enzyme', () => {
    // What issue #69 asked for survives the revision; only the substitution is gone.
    expect(displayEnzymeName('AccEBI')).toBe('BamHI')
    expect(enzymeFilterValue('AccEBI')).toBe('accebi')
    // And OVE's cut-site dialog now NAMES the tube, because the map no longer does: the user has to
    // be able to get from the chosen name to the bottle in the freezer.
    expect(enzymeNote('AccEBI')).toBe('FastDigest #505 (BamHI)')
    expect(enzymeNote('DraI')).toBe('FastDigest #593')
    expect(enzymeNote('UbaN13I')).toBe('') // stocked under two different tubes → claim nothing
  })

  it('exposes exactly ONE bridge global — the note, nothing for the alias row', () => {
    // INVERTED 2026-07-29, an hour after it was written: a second global (`enzymeKitBadge`) put tube
    // numbers on the cut-site dialog's "Aliases" tags. The tube number does not belong in the alias
    // row. The report had DESCRIBED where BpiI was buried, and a description was misread as a spec.
    // Asserted negatively so the same misreading cannot re-add it.
    // Matched against the IMPLEMENTATION, not the word: the removal comment in that file names
    // `enzymeKitBadge` on purpose, and a tombstone explaining why something is gone is worth more
    // than a test that forbids mentioning it.
    const bridge = readFileSync(new URL('./enzymeNoteBridge.ts', import.meta.url), 'utf8')
    expect(bridge).not.toMatch(/export function enzymeKitBadge/)
    expect(bridge.match(/window\.__seqEditor\w+ =/g)).toEqual(['window.__seqEditorEnzymeNote ='])
  })

  it('EnzymePanel reads its checkbox state through enzymeFilterValue', () => {
    // A source scan, because importing the panel drags in @teselagen/ove — and its CSS, which the
    // node test environment cannot parse. Keeping the read side pinned to the same named function as
    // the write side is what stops the two drifting apart again.
    const src = readFileSync(new URL('./EnzymePanel.tsx', import.meta.url), 'utf8')
    expect(src).toContain('enzymeFilterValue')
    expect(src).not.toMatch(/removeFilterEntry\(\s*item\.value\s*,/)
  })

  it('addEnzymesToFilter does not rename what it is given', () => {
    // Source scan for the same reason (the controller imports the OVE bundle). `displayEnzymeName`
    // reappearing in this file would mean the substitution is back.
    const src = readFileSync(new URL('./enzymeFilterController.ts', import.meta.url), 'utf8')
    expect(src).not.toMatch(/^\s*import .*\bdisplayEnzymeName\b/m)
  })
})
