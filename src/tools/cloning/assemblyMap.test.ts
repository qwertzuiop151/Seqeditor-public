// The assembly map: every PCR product of a plan in full, N between them, primers over their whole length. Each assertion reads the map
// the way a person would: the bases under an annotation are the bases it names, the primers are the oligos of the plan, and the bases a
// primer adds to a part are exactly the amplicon minus the part.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { ASSEMBLY_MAP_SPACER, assemblyMapOfPlan } from './assemblyMap'
import { planCloning } from './planCloning'
import { isFailure, type CloningPlan } from './cloningTypes'
import { ALL_SITES, randomDna, part } from './cloningTestSequences'

const baseAt = (seq: string, f: { start: number; end: number; strand: 1 | -1 }) => {
  const s = seq.slice(f.start, f.end + 1)
  return f.strand === -1 ? revComp(s) : s
}

function planOf(chemistry: 'typeIIS' | 'gibson', seed: number) {
  const parts = [part('P1', 900, seed), part('P2', 700, seed + 1), part('P3', 1100, seed + 2)]
  const plan = planCloning(parts, chemistry === 'typeIIS' ? { chemistry, typeIIS: { enzymes: ['SapI'] } } : { chemistry })
  if (isFailure(plan)) throw new Error(plan.reason)
  return plan
}

describe('the assembly map of a plan', () => {
  for (const chemistry of ['typeIIS', 'gibson'] as const) {
    it(`${chemistry}: the PCR products stand in full, one after the other, an N block after each, and the map is a ring`, () => {
      const plan = planOf(chemistry, 11)
      const map = assemblyMapOfPlan(plan, 'map')
      // an N block after every product, the last one included: it closes the circle
      const expected = plan.amplicons.map((a) => a.sequence.toUpperCase() + 'N'.repeat(ASSEMBLY_MAP_SPACER)).join('')
      expect(map.sequence).toBe(expected)
      expect(map.circular).toBe(true)
      for (const f of map.features) {
        expect(f.start, f.name).toBeGreaterThanOrEqual(0)
        expect(f.end, f.name).toBeLessThan(map.sequence.length)
        expect(f.end, f.name).toBeGreaterThanOrEqual(f.start)
        // no annotation covers a base of the N block
        expect(baseAt(map.sequence, f).includes('N'.repeat(5)), f.name).toBe(false)
      }
    })

    it(`${chemistry}: every primer is annotated over its whole length and carries its sequence in the note`, () => {
      const plan = planOf(chemistry, 21)
      const map = assemblyMapOfPlan(plan, 'map')
      const placed = map.features.filter((f) => f.type === 'PCR_primer')
      expect(placed.length).toBe(plan.amplicons.length * 2)
      for (const f of placed) {
        const p = plan.primers.find((x) => x.name === f.name)
        expect(p, f.name).toBeTruthy()
        expect(baseAt(map.sequence, f), f.name).toBe(p!.sequence.toUpperCase())
        expect(f.notes.note.join(' ')).toContain(p!.sequence)
      }
    })

    it(`${chemistry}: a product is the part, the neighbours' own bases its primers carry, and what the primers added, and nothing else`, () => {
      const plan = planOf(chemistry, 31)
      const map = assemblyMapOfPlan(plan, 'map')
      let checked = 0
      let cursor = 0
      for (const a of plan.amplicons) {
        const o = cursor // the products stand in order, an N block after each
        cursor += a.length + ASSEMBLY_MAP_SPACER
        const span = plan.parts.find((p) => p.id === a.moleculeId)
        if (!span) continue
        const inProduct = (f: { start: number; end: number }) => f.start >= o && f.end <= o + a.length - 1
        // the original-region bar (issue #192: kept), no "<amplicon> PCR product" bar any more
        const bases = map.features.find((f) => f.type === 'misc_feature' && inProduct(f) && f.name === span.name)!
        const added = map.features.filter((f) => /nt added$/.test(f.name) && inProduct(f))
        const addedLen = added.reduce((n, f) => n + (f.end - f.start + 1), 0)
        // the bases of a neighbouring part that an enzyme tail carries after its spacer are the construct's own bases, named after their part: not "added" (03.12.2026)
        const neighbours = map.features.filter((f) => inProduct(f) && (f.notes?.note ?? []).some((t) => /bases of the construct itself, not added bases/.test(t)))
        const neighbourLen = neighbours.reduce((n, f) => n + (f.end - f.start + 1), 0)
        expect(bases.end - bases.start + 1 + addedLen + neighbourLen, a.name).toBe(a.length)
        expect(added.every((f) => f.end < bases.start || f.start > bases.end)).toBe(true)
        expect(neighbours.every((f) => f.end < bases.start || f.start > bases.end)).toBe(true)
        checked++
      }
      expect(checked).toBeGreaterThan(0)
    })

    it(`${chemistry}: the bases a primer added to a part are named by the primer: the ones in front of the part by the forward primer of the product, the ones behind it by the reverse primer`, () => {
      const plan = planOf(chemistry, 31)
      const map = assemblyMapOfPlan(plan, 'map')
      let front = 0
      let back = 0
      let cursor = 0
      for (const a of plan.amplicons) {
        const o = cursor
        cursor += a.length + ASSEMBLY_MAP_SPACER
        const span = plan.parts.find((p) => p.id === a.moleculeId)
        if (!span) continue
        for (const f of map.features.filter((x) => /nt added$/.test(x.name) && x.start >= o && x.end <= o + a.length - 1)) {
          const inFront = f.start === o
          expect(inFront || f.end === o + a.length - 1, `${a.name}: ${f.name} is at an end of the product`).toBe(true)
          expect(f.name).toBe(`${f.end - f.start + 1} nt added`)
          expect(f.notes.note, `${a.name}: ${f.name}`).toEqual([`not part of ${span.name}; from ${inFront ? a.primers[0] : a.primers[1]}`])
          if (inFront) front++
          else back++
        }
      }
      expect(front + back).toBeGreaterThan(0)
      // the tails of a Type IIS primer pair stand at both ends of a product (a Gibson overlap is carried by one of the two primers of a junction, so this plan may have bars on one side only)
      if (chemistry === 'typeIIS') expect(Math.min(front, back)).toBeGreaterThan(0)
    })
  }

  it('Type IIS: sites, overhangs and the fragment kept after the digest lie on the bases they name', () => {
    const plan = planOf('typeIIS', 41)
    const map = assemblyMapOfPlan(plan, 'map')
    const sites = map.features.filter((f) => f.name === 'SapI site')
    expect(sites.length).toBeGreaterThanOrEqual(plan.amplicons.length * 2)
    for (const f of sites) expect(baseAt(map.sequence, f)).toBe('GCTCTTC')
    for (const f of map.features.filter((x) => / overhang$/.test(x.name))) expect(baseAt(map.sequence, { ...f, strand: 1 })).toBe(f.name.split(' ')[0])
    // issue #192: the "fragment after … digest" bar and the "… PCR product" bar are gone
    expect(map.features.some((f) => /digest$/.test(f.name) || / PCR product$/.test(f.name))).toBe(false)
    // the overhangs of the plan are the overhangs on the map
    const onMap = new Set(map.features.filter((f) => / overhang$/.test(f.name)).map((f) => f.name.split(' ')[0]))
    for (const j of plan.junctions) expect(onMap.has(j.sequence), j.sequence).toBe(true)
  })

  it('restores the annotations of the original plasmid on the product, on the bases they name (issue #192)', () => {
    const plan = planOf('gibson', 61)
    const a = plan.amplicons[0]
    const span = plan.parts.find((p) => p.id === a.moleculeId)!
    // a feature in the MIDDLE of the part, where the product keeps the molecule's own bases
    const fs = Math.floor(span.length / 2)
    const parts = [{ id: span.id, annotations: [{ name: 'gfp', type: 'CDS', start: fs, end: fs + 59, strand: 1 as const, qualifiers: { note: ['from the source'] } }] }]
    const map = assemblyMapOfPlan(plan, 'map', parts)
    const molecule = plan.target.slice(span.start, span.start + span.length).toUpperCase()
    const drawn = map.features.find((f) => f.name === 'gfp')!
    expect(drawn, 'the source feature is on the map').toBeTruthy()
    expect(drawn.type).toBe('CDS')
    expect(drawn.notes.note).toEqual(['from the source'])
    expect(baseAt(map.sequence, drawn)).toBe(molecule.slice(fs, fs + 60))
  })

  it('names no verdict and uses no dash in what the map says', () => {
    const map = assemblyMapOfPlan(planOf('typeIIS', 51), 'map')
    for (const f of map.features) {
      const text = [f.name, ...Object.values(f.notes).flat()].join(' ')
      expect(text).not.toMatch(/[–—]/)
      expect(text).not.toMatch(/off-?target|intended|dominat/i)
    }
  })
})

describe('the annotations of the original plasmids on the assembly map (issue #192)', () => {
  const note = { name: '', type: 'CDS', start: 100, end: 159, strand: 1 as const, qualifiers: {} as Record<string, string[]> }

  it('a two-step plan: every product carries them, the arc products too, also an arc across the origin, each on the bases it names', () => {
    // unequal lengths on purpose: with equal ones the construct is a multiple of the arc across the origin and a wrong modulus gives the right answer by chance
    const parts = [800, 700, 650, 900].map((len, i) => part(`P${i}`, len, 70 + i))
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['BsaI', 'AarI', 'SapI'], stages: 'two-step' } })
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    // the first way the search cuts four parts: the arc (P3 + P0) across the origin of the construct, and (P1 + P2)
    expect(plan.amplicons.filter((a) => a.moleculeId.startsWith('arc')).map((a) => a.name).sort()).toEqual(['P1 + P2', 'P3 + P0'])
    const give = parts.map((p, i) => ({ id: p.id, annotations: [{ ...note, name: `feat${i}` }] }))
    const map = assemblyMapOfPlan(plan, 'map', give)
    for (const [i, span] of plan.parts.entries()) {
      const wanted = plan.target.slice(span.start + 100, span.start + 160).toUpperCase()
      const drawn = map.features.filter((f) => f.name === `feat${i}`)
      // once on the part's own product, once more on the arc product that contains it
      expect(drawn.length, `feat${i}`).toBe(2)
      for (const f of drawn) expect(baseAt(map.sequence, f), `feat${i}`).toBe(wanted)
    }
  })

  it('a product made of a part cut short by its neighbour keeps what lies inside, and drops a primer annotation that is cut (half a primer is not a smaller truth)', () => {
    const target = randomDna(300, 77, ALL_SITES).toUpperCase()
    // the product lacks the first and the last 10 bases of the part (a neighbour's primer carries them)
    const plan = {
      target,
      parts: [{ index: 0, id: 'P', name: 'P', start: 0, length: 300 }],
      primers: [],
      junctions: [],
      amplicons: [{ name: 'P', length: 280, template: 'P', moleculeId: 'P', stage: 1, primers: ['f', 'r'], sequence: target.slice(10, 290), tube: 'A' }],
    } as unknown as CloningPlan
    const map = assemblyMapOfPlan(plan, 'map', [
      {
        id: 'P',
        annotations: [
          { ...note, name: 'cutPrimer', type: 'PCR_primer', start: 5, end: 24 },
          // the product lacks the last ten bases of the part as well: a primer annotation over them is cut at its right end
          { ...note, name: 'cutPrimerRight', type: 'PCR_primer', start: 275, end: 294 },
          { ...note, name: 'cutFeature', type: 'CDS', start: 5, end: 24 },
          { ...note, name: 'wholePrimer', type: 'primer_bind', start: 50, end: 69 },
        ],
      },
    ])
    // a cut piece of an annotation is named with a sign (<cutFeature below), so a dropped primer is looked for as part of a name: nothing of either primer is on the map
    expect(map.features.filter((f) => /cutPrimer/.test(f.name))).toEqual([])
    // the product cuts it short at its left end: the sign says so, and the note says how much of it is here
    expect(map.features.some((f) => f.name === 'cutFeature')).toBe(false)
    const cut = map.features.find((f) => f.name === '<cutFeature')!
    expect([cut.start, cut.end]).toEqual([0, 14]) // molecule 10..24: the part of it that is in the product
    expect(cut.notes.note!.at(-1)).toBe('Partial annotation: 15 of 20 bp are in this product; the original continues past its left end.')
    const whole = map.features.find((f) => f.name === 'wholePrimer')!
    expect(baseAt(map.sequence, whole)).toBe(target.slice(50, 70))
  })

  it('an annotation on the reverse strand that its part has cut already keeps its strand and its sign on the map, and says how much of it is in the product', () => {
    const target = randomDna(300, 78, ALL_SITES).toUpperCase()
    const plan = {
      target,
      parts: [{ index: 0, id: 'P', name: 'P', start: 0, length: 300 }],
      primers: [],
      junctions: [],
      amplicons: [{ name: 'P', length: 280, template: 'P', moleculeId: 'P', stage: 1, primers: ['f', 'r'], sequence: target.slice(10, 290), tube: 'A' }],
    } as unknown as CloningPlan
    // 60 of the 200 bp of the original lie in the part (it goes on past the part's left end), on bases 100 to 159 of the molecule
    const map = assemblyMapOfPlan(plan, 'map', [{ id: 'P', annotations: [{ ...note, name: 'revgene', strand: -1 as const, clipped: true, clippedStart: true, fullLength: 200 }] }])
    expect(map.features.some((f) => f.name === 'revgene')).toBe(false)
    const drawn = map.features.find((f) => f.name === '<revgene')!
    expect(drawn, 'the cut piece is drawn, with the sign of its cut end').toBeTruthy()
    expect([drawn.start, drawn.end, drawn.strand]).toEqual([90, 149, -1]) // molecule bases 100 to 159 are bases 90 to 149 of a product that begins at molecule base 10
    expect(drawn.notes.note).toEqual(['Partial annotation: 60 of 200 bp are in this product; the original continues past its left end.'])
  })

  it('leaves out the bar of where a part came from where the part IS its own feature, and keeps it for a plain selection', () => {
    const plan = planOf('gibson', 81)
    const span = plan.parts[0]
    const own = { id: span.id, annotations: [{ ...note, name: span.name, start: 0, end: span.length - 1 }] }
    const asFeature = assemblyMapOfPlan(plan, 'map', [own])
    expect(asFeature.features.filter((f) => f.name === span.name)).toHaveLength(1)
    expect(asFeature.features.find((f) => f.name === span.name)!.type).toBe('CDS')
    const asSelection = assemblyMapOfPlan(plan, 'map', [{ id: span.id, annotations: [{ ...note, name: 'other' }] }])
    expect(asSelection.features.filter((f) => f.name === span.name && f.type === 'misc_feature')).toHaveLength(1)
  })
})
