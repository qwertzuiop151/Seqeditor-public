// "Digest with the enzymes I picked" (2026-07-28). The planner searches for a good
// combination; this one does exactly what it is told and then says what the gel will look like.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { manualDigest, findComigrating } from './manualDigest'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { fastDigestEnzymeDefs } from './fastDigestSet'

const DEFS = getAllEnzymeDefs()

/** A construct with one EcoRI site (GAATTC) and one BamHI site (GGATCC), ~1.2 kb apart. */
function build(): string {
  const filler = (n: number, base = 'A') => base.repeat(n)
  return (
    filler(500, 'A') + 'GAATTC' + filler(1200, 'T') + 'GGATCC' + filler(800, 'C')
  )
}

describe('manualDigest', () => {
  const seq = build()

  it('cuts with exactly the enzymes named, and nothing else', () => {
    const r = manualDigest(seq, true, DEFS, ['EcoRI'])
    expect(r.cuts.map((c) => c.enzyme)).toEqual(['EcoRI'])
    expect(r.cuts[0].positions).toHaveLength(1)
    // One cut on a circle = one fragment, the whole plasmid.
    expect(r.fragments).toEqual([seq.length])
  })

  it('two enzymes give the two fragments between their sites', () => {
    const r = manualDigest(seq, true, DEFS, ['EcoRI', 'BamHI'])
    expect(r.fragments).toHaveLength(2)
    expect(r.fragments.reduce((a, b) => a + b, 0)).toBe(seq.length)
  })

  it('the same enzymes on a LINEAR molecule give one more fragment', () => {
    const circularFrags = manualDigest(seq, true, DEFS, ['EcoRI', 'BamHI']).fragments
    const linearFrags = manualDigest(seq, false, DEFS, ['EcoRI', 'BamHI']).fragments
    expect(linearFrags).toHaveLength(circularFrags.length + 1)
  })

  it('an enzyme that does not cut is REPORTED, not silently dropped', () => {
    const r = manualDigest(seq, true, DEFS, ['EcoRI', 'HindIII'])
    expect(r.nonCutters).toEqual(['HindIII'])
    // and it still appears in the per-enzyme table with zero cuts
    expect(r.cuts.find((c) => c.enzyme === 'HindIII')!.positions).toEqual([])
  })

  it('picking only non-cutters leaves the plasmid whole rather than erroring', () => {
    const r = manualDigest(seq, true, DEFS, ['HindIII'])
    expect(r.fragments).toEqual([])
    expect(r.nonCutters).toEqual(['HindIII'])
  })

  it('handles an empty selection and an empty sequence', () => {
    expect(manualDigest(seq, true, DEFS, []).fragments).toEqual([])
    expect(manualDigest('', true, DEFS, ['EcoRI']).fragments).toEqual([])
  })
})

// The rule a gel is read by: two fragments of the same size are ONE band, and that is a reason
// not to use the digest. The planner rejects such a combination outright; a digest the user chose
// must be shown with the consequence spelled out instead.
describe('findComigrating', () => {
  it('flags fragments that would run as one band', () => {
    expect(findComigrating([3000, 2000, 2010])).toEqual([[2000, 2010]])
  })

  it('leaves clearly separated fragments alone', () => {
    expect(findComigrating([3000, 2000, 1000])).toEqual([])
  })

  it('groups three that all pile up together', () => {
    expect(findComigrating([1000, 1005, 1010])).toEqual([[1000, 1005, 1010]])
  })

  it('ignores fragments that are not on the gel at all', () => {
    // 40 and 41 bp both run off the bottom — they are not a co-migrating BAND, they are no band.
    expect(findComigrating([3000, 40, 41])).toEqual([])
  })

  it('two big fragments in the compressed region DO co-migrate', () => {
    expect(findComigrating([9000, 9200])).toEqual([[9000, 9200]])
  })
})

// ISSUE #105 — the panel must not pre-tick anything. It seeded itself from the map's cut-site
// filter, and because the seeding effect depended on the cut-count memo (rebuilt on every plasmid
// or topology change) it kept RE-IMPOSING those enzymes over the user's own ticks. The idea was ruled
// out entirely, so the negative is pinned here: a component test is impossible in this
// environment (the panel imports EnzymePanel.css, which the node runner cannot parse), so the
// source itself is the subject — the same approach enzymeFilterValue.test.ts takes.
describe('manual digest starts with no enzyme ticked (#105)', () => {
  const src = readFileSync(new URL('./ManualDigestPanel.tsx', import.meta.url), 'utf8')

  it('does not read the map cut-site filter at all', () => {
    expect(src).not.toMatch(/readFilter/)
  })

  it('initialises the chosen enzymes as an empty list', () => {
    expect(src).toMatch(/useState<string\[\]>\(\[\]\)/)
  })
})


// AN ALIAS IS THE SAME ENZYME (reported 2026-08-19). The chosen name used to be
// matched against a definition's canonical name only. Against a def set that ships BOTH spellings —
// our 353-enzyme universe, which is what the panel passes — that is invisible. Against a set with
// ONE def per enzyme it is a wrong answer shaped like a right one: no def matches, no cuts are
// computed, and the name falls through into `nonCutters`, i.e. "this enzyme does not cut". So the
// subject here is the KIT set (one def per tube, spelled the way the kit sheet spells it), because
// the full library cannot reproduce it.
describe('a chosen name resolves through aliases too', () => {
  const KIT = fastDigestEnzymeDefs()
  /** ~1.6 kb with one BpiI/BbsI site (GAAGAC) and one BsaI/Eco31I site (GGTCTC). */
  const seq = 'A'.repeat(400) + 'GAAGAC' + 'T'.repeat(700) + 'GGTCTC' + 'C'.repeat(500)

  it('the kit set really holds only one of the two spellings', () => {
    const names = KIT.map((e) => String(e.name))
    expect(names).toContain('BpiI')
    expect(names).not.toContain('BbsI')
  })

  it('BbsI cuts where BpiI cuts, and is NOT reported as a non-cutter', () => {
    const alias = manualDigest(seq, true, KIT, ['BbsI'])
    const canonical = manualDigest(seq, true, KIT, ['BpiI'])
    expect(alias.cuts[0].positions).toEqual(canonical.cuts[0].positions)
    expect(alias.cuts[0].positions.length).toBeGreaterThan(0)
    expect(alias.nonCutters).toEqual([])
    expect(alias.fragments).toEqual(canonical.fragments)
  })

  it("reports the name the user typed, never the definition name", () => {
    expect(manualDigest(seq, true, KIT, ['BbsI']).cuts.map((c) => c.enzyme)).toEqual(['BbsI'])
  })

  it('two spellings of ONE enzyme do not cut the plasmid twice', () => {
    const one = manualDigest(seq, true, KIT, ['BpiI'])
    const both = manualDigest(seq, true, KIT, ['BpiI', 'BbsI'])
    expect(both.cuts.map((c) => c.enzyme)).toEqual(['BpiI', 'BbsI'])
    expect(both.cuts[1].positions).toEqual(one.cuts[0].positions)
    expect(both.fragments).toEqual(one.fragments)
  })

  it('an alias of a second enzyme adds its cut (Eco31I = BsaI)', () => {
    const r = manualDigest(seq, true, KIT, ['BbsI', 'Eco31I'])
    expect(r.nonCutters).toEqual([])
    expect(r.fragments).toHaveLength(2)
    expect(r.fragments.reduce((a, b) => a + b, 0)).toBe(seq.length)
  })

  it('the full universe is unaffected — both spellings are their own definition there', () => {
    expect(manualDigest(seq, true, DEFS, ['BbsI']).cuts[0].positions).toEqual(
      manualDigest(seq, true, DEFS, ['BpiI']).cuts[0].positions,
    )
  })
})
