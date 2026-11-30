// His answer of 30.11.2026 ("Ja, ich wuerde schon sagen."): every overlap of the chain of a part made by overlap extension is marked, in the assembly map and in the row of the part: the outer forward primer, the tiles and
// the outer reverse primer pair in twos, k + 1 overlaps for k tiles (five for four), the two of the end tiles with the outer primers included. Until then only the overlaps of the tiles were marked (three for four).
// The expectation is worked out HERE from the bases of the plan, never from the code under test (tileLayoutOf): each oligo of the chain is searched in the product of its PCR (a top-strand oligo as it is, a
// bottom-strand oligo as its reverse complement), and two neighbours pair over the bases they both cover. 40 random parts of 61 to 500 bases in two methods, the neighbours of 600 bases.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { assemblyMapOfPlan } from './assemblyMap'
import { DEFAULT_RULES, type CloningPlan, type DesignedPrimer } from './cloningTypes'
import { overlapExtensionLine } from './overlapExtensionLine'
import { overlapExtensionTestPlans } from './overlapExtensionTestPlans'

interface Expected {
  /** Where the two neighbours pair on the product, 0-based and inclusive. */
  start: number
  end: number
  /** The two oligos, in the order of the chain. */
  between: [DesignedPrimer, DesignedPrimer]
}

/** The chain of the part (outer forward primer, tiles, outer reverse primer) and the overlap of every two neighbours, from the bases. */
function chainFromTheBases(plan: CloningPlan) {
  const made = plan.made!.find((m) => m.mode === 'overlap')!
  const amplicon = plan.amplicons.find((a) => a.moleculeId === made.id)!
  const product = amplicon.sequence.toUpperCase()
  const byName = (name: string) => plan.primers.find((p) => p.name === name)!
  const chain = [byName(amplicon.primers[0]), ...made.oligos.map((k) => plan.primers[k]), byName(amplicon.primers[1])]
  const spans = chain.map((oligo) => {
    const bases = oligo.sequence.toUpperCase()
    const at = product.indexOf(oligo.direction === 'forward' ? bases : revComp(bases))
    return { oligo, start: at, end: at + bases.length - 1 }
  })
  const expected: Expected[] = []
  for (let k = 0; k + 1 < spans.length; k++) {
    expected.push({ start: Math.max(spans[k].start, spans[k + 1].start), end: Math.min(spans[k].end, spans[k + 1].end), between: [spans[k].oligo, spans[k + 1].oligo] })
  }
  return { made, amplicon, product, tiles: made.oligos.length, spans, expected }
}

describe('the overlaps of the chain of a part made by overlap extension, worked out from the bases', () => {
  it('are k + 1 for k tiles, each of two oligos on opposite strands that share their bases: two tiles over the overlap of the rules, an end tile with an outer primer over at least that', () => {
    expect(overlapExtensionTestPlans.length).toBeGreaterThanOrEqual(30)
    for (const { plan, len, chemistry } of overlapExtensionTestPlans) {
      const label = `${chemistry}, ${len} bp`
      const { tiles, spans, expected, product } = chainFromTheBases(plan)
      expect(spans.every((s) => s.start >= 0), `${label}: every oligo of the chain lies on the product`).toBe(true)
      expect(expected.length, `${label}: k + 1 overlaps for k tiles`).toBe(tiles + 1)
      expected.forEach((x, k) => {
        const length = x.end - x.start + 1
        expect(x.between[0].direction === x.between[1].direction, `${label}: neighbours ${k} and ${k + 1} lie on opposite strands`).toBe(false)
        const outer = k === 0 || k === expected.length - 1
        if (outer) expect(length, `${label}: the overlap with an outer primer`).toBeGreaterThanOrEqual(DEFAULT_RULES.tileOverlap)
        else expect(length, `${label}: the overlap of two tiles`).toBe(DEFAULT_RULES.tileOverlap)
        // the two oligos hold the same bases there: the bases of the product, once as they are and once as their reverse complement
        const stretch = product.slice(x.start, x.end + 1)
        for (const oligo of x.between) {
          const bases = oligo.sequence.toUpperCase()
          expect(bases.includes(oligo.direction === 'forward' ? stretch : revComp(stretch)), `${label}: ${oligo.name} holds the overlap`).toBe(true)
        }
      })
    }
  })
})

describe('the assembly map', () => {
  it('marks every overlap of the chain: the bars are at the places the bases give, in the product of the part, and each says who shares it', () => {
    for (const { plan, len, chemistry } of overlapExtensionTestPlans) {
      const label = `${chemistry}, ${len} bp`
      const { amplicon, product, tiles, expected } = chainFromTheBases(plan)
      const map = assemblyMapOfPlan(plan, 'map', [])
      // the product of the part starts where its outer forward primer starts (its 5' end is the start of the product)
      const forwardBars = map.features.filter((f) => f.type === 'PCR_primer' && f.name === amplicon.primers[0])
      expect(forwardBars.length, `${label}: the outer forward primer is annotated once`).toBe(1)
      const o = forwardBars[0].start
      const bars = map.features.filter((f) => f.type === 'misc_feature' && /^\d+ nt overlap$/.test(f.name) && f.start >= o && f.end <= o + product.length - 1)
      expect(bars.length, `${label}: five bars for four tiles, k + 1 for k`).toBe(tiles + 1)
      expect(bars.map((f) => [f.start - o, f.end - o]).sort((a, b) => a[0] - b[0]), label).toEqual(expected.map((x) => [x.start, x.end]).sort((a, b) => a[0] - b[0]))
      for (const f of bars) {
        expect(f.name, label).toBe(`${f.end - f.start + 1} nt overlap`)
        expect(map.sequence.slice(f.start, f.end + 1).toUpperCase(), `${label}: the bar lies over bases of the product`).toBe(product.slice(f.start - o, f.end - o + 1))
      }
      const notes = (f: (typeof bars)[number]): string => (f.notes?.note ?? []).join(' ')
      const first = bars.find((f) => f.start - o === expected[0].start)!
      const last = bars.find((f) => f.start - o === expected[expected.length - 1].start)!
      expect(notes(first), `${label}: the first overlap is shared by the forward primer and tile 1`).toBe(`shared by the forward primer and tile 1 of ${amplicon.name}`)
      expect(notes(last), `${label}: the last overlap is shared by the last tile and the reverse primer`).toBe(`shared by tile ${tiles} and the reverse primer of ${amplicon.name}`)
    }
  })
})

describe('the row of the part in the junction area', () => {
  it('marks every overlap of the chain at the places the bases give: the row draws the product at 0, so the places are those on the product', () => {
    for (const { plan, input, len, chemistry } of overlapExtensionTestPlans) {
      const label = `${chemistry}, ${len} bp`
      const { made, tiles, expected } = chainFromTheBases(plan)
      const line = overlapExtensionLine(plan, made, input)!
      const bars = Object.values(line.features).filter((f) => f.type === 'misc_feature' && /^\d+ nt overlap$/.test(f.name))
      expect(bars.length, `${label}: k + 1 bars for k tiles`).toBe(tiles + 1)
      expect(bars.map((f) => [f.start, f.end]).sort((a, b) => a[0] - b[0]), label).toEqual(expected.map((x) => [x.start, x.end]).sort((a, b) => a[0] - b[0]))
    }
  })
})
