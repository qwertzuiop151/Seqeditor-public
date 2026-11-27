// A "tail" stretch in the oligo diagram is made of the construct's OWN bases, and the diagram says so (25.11.2026: "tail" was completely misleading; it has to be clear that these
// are not random nucleotides). Between the overhang and the part an oligo anneals to, an oligo can carry bases of the neighbouring part: the overhang is the seam of two PCR products, so everything in
// front of it comes from the left product, even where the overhang lies a few bases inside the right part. The stretch is named after the part its bases come from ("P1, 3 nt"), never "tail", and its note
// says that they are not added bases. The claim is checked against the sequences of the parts, not against the planner's own bookkeeping.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { junctionLine } from './junctionLine'
import { bindingLengths, OWN_BASES_LEGEND, oligoSegmentLabel, oligoSegments, oligoTailNote } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart } from './cloningTypes'
import { randomDna } from './cloningTestSequences'

describe('oligoSegmentLabel and oligoTailNote', () => {
  const tail = { text: 'ACT', role: 'tail' as const, binds: false }

  it('names the part the bases come from, and says "native" where it is not known', () => {
    expect(oligoSegmentLabel(tail, 'Esp3I', 'P1')).toBe('P1, 3 nt')
    expect(oligoSegmentLabel(tail, undefined)).toBe('native, 3 nt')
  })

  it('never calls the stretch "tail" (that is what the whole 5\' extension of an oligo is called, not these bases)', () => {
    for (const origin of [undefined, 'P1', 'vector']) expect(oligoSegmentLabel(tail, 'BsaI', origin)).not.toMatch(/tail/i)
  })

  it('says in the note that the bases are the construct\'s own and not added', () => {
    expect(oligoTailNote(3, 'P1', false)).toMatch(/3 nt of P1: bases of the construct itself, not added bases/)
    expect(oligoTailNote(3, 'P1', false)).toMatch(/overhang lies inside P1/)
    expect(oligoTailNote(4, 'P0', true)).toMatch(/also pair with the template/)
    expect(oligoTailNote(34, undefined, false)).toMatch(/not added bases/)
  })
})

describe('the junction line of a Type IIS plan', () => {
  // six parts of 50 % G/C: the planner puts the overhang a few bases inside the neighbouring part where the first four bases at the seam are not a usable overhang (measured: about 3 of 10 oligos carry such bases)
  const parts: CloningPart[] = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, sequence: randomDna(300 + 40 * i, 100 + i, [], 0.5).toUpperCase() }))
  const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'auto', enzymes: ['BpiI', 'BsaI', 'Esp3I', 'SapI'], candidates: true } })
  if (isFailure(plan)) throw new Error(plan.reason)
  const binding = bindingLengths(plan, planTemplates(plan, parts))
  const lines = plan.junctions.map((j) => ({ j, r: junctionLine(plan, j, binding) }))

  it('draws no stretch named "tail" and gives every stretch of the construct\'s own bases the name of its part and a note', () => {
    let named = 0
    for (const { r } of lines) {
      if (!r.ok) continue
      for (const f of Object.values(r.line.features)) {
        if (f.type !== 'misc_feature') continue
        expect(f.name).not.toMatch(/^tail/i)
        const m = /^(P\d+), (\d+) nt$/.exec(f.name)
        if (!m) continue
        named++
        expect(f.end - f.start + 1).toBe(Number(m[2]))
        expect((f.notes?.note ?? []).join(' ')).toMatch(/not added bases|also pair with the template/)
      }
    }
    expect(named).toBeGreaterThan(0)
  })

  it('names the neighbouring part for bases beyond the template: they are the first bases of the right part, or the last bases of the left part', () => {
    let checked = 0
    for (const { j, r } of lines) {
      if (!r.ok) continue
      const left = parts.find((p) => p.name === j.leftPart)!
      const right = parts.find((p) => p.name === j.rightPart)!
      const rev = plan.primers.find((p) => p.name === plan.amplicons.find((a) => a.name === j.leftPart)?.primers[1])
      const fwd = plan.primers.find((p) => p.name === plan.amplicons.find((a) => a.name === j.rightPart)?.primers[0])
      if (!rev || !fwd) continue
      for (const [primer, own, neighbour] of [[rev, left, right], [fwd, right, left]] as const) {
        for (const seg of oligoSegments(primer, j.enzyme, binding.get(primer.name) ?? primer.annealing.length)) {
          if (seg.role !== 'tail' || seg.binds) continue
          checked++
          const onTheConstructStrand = primer.direction === 'reverse' ? revComp(seg.text) : seg.text
          // the bases lie in the neighbour: right after the seam for the oligo of the left part, right before it for the oligo of the right part
          if (primer.direction === 'reverse') expect(neighbour.sequence.startsWith(onTheConstructStrand)).toBe(true)
          else expect(neighbour.sequence.endsWith(onTheConstructStrand)).toBe(true)
          expect(oligoSegmentLabel(seg, j.enzyme, neighbour.name)).toBe(`${neighbour.name}, ${seg.text.length} nt`)
          expect(own.name).not.toBe(neighbour.name)
        }
      }
    }
    expect(checked).toBeGreaterThan(0)
  })

  // the line that explains it, because the hover note of a bar is not shown by the sequence view (measured in the packaged build 25.11.2026: no tooltip on a feature bar)
  it('sets the explaining line for exactly the junction lines that draw a stretch named after a part or "native", and says in words that these are not added bases', () => {
    let withOwnBases = 0
    for (const { r } of lines) {
      if (!r.ok) continue
      const drawn = Object.values(r.line.features).some((f) => f.type === 'misc_feature' && /^(P\d+|native), \d+ nt$/.test(f.name))
      expect(r.line.ownBases).toBe(drawn)
      if (drawn) withOwnBases++
    }
    expect(withOwnBases).toBeGreaterThan(0)
    expect(OWN_BASES_LEGEND).toMatch(/bases of the construct itself, not added bases/)
    expect(OWN_BASES_LEGEND).not.toMatch(/[–—]/) // no dash in a text of the window
  })

  it('draws the explaining line once above the junction lines, and only where such a stretch is drawn', () => {
    const view = readFileSync(new URL('./JunctionLines.tsx', import.meta.url), 'utf8')
    expect(view).toContain("lines.some(({ r }) => r.ok && r.line.ownBases)")
    expect(view).toMatch(/\{ownBases && <div style=\{toolMuted\}>\{OWN_BASES_LEGEND\}<\/div>\}/)
  })
})
