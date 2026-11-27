// New primers for a selected region (issue #208): the product is EXACTLY the region. Checked against readings that share no code with the design:
// a plain scan of the construct for where each primer's 3' end occurs (both strands), and the PCR of the pair by `inSilicoPcr` (its own matcher),
// which must give ONE product of the region's size with its sites on the region's edges. Pure logic; the window itself is pinned on its source in
// pcrWorkbench.test.ts.
import { describe, expect, it } from 'vitest'
import { designNotes, designRegionPrimers, existingEdgeOligo, pairOfDesign, minDesignRegion } from './designRegionPrimers'
import { simulatePair } from './primersForRegion'
import { DEFAULT_RULES } from '../cloning/cloningTypes'
import { revComp } from '../../util/dna'
import { rangeLength } from '../../util/rangeGeometry'
import type { Oligo } from '../../io/oligoMatch'
import type { StoredOligoTable } from '../../io/oligoTableStore'
import type { OligoTableWrite } from '../../io/oligoTableWriteNative'
import { addNewOligosToList, numberNewOligos } from '../cloning/oligoListActions'

/** A pseudo-random construct (mulberry32: no short period, so a long construct has no repeats of its own; an LCG's low bits repeat after 2^18 bases or less). */
function randomBases(n: number, seed: number): string {
  let a = seed | 0
  let s = ''
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    s += 'ACGT'[((t ^ (t >>> 14)) >>> 0) % 4]
  }
  return s
}

/** The region's bases (0-based inclusive; start > end spans the origin of a circle). */
const regionBases = (seq: string, start: number, end: number): string => (start <= end ? seq.slice(start, end + 1) : seq.slice(start) + seq.slice(0, end + 1))

/** How often `probe` occurs on either strand of the construct: a plain scan. */
function occurrences(seq: string, circular: boolean, probe: string): number {
  const hay = circular ? seq + seq.slice(0, probe.length - 1) : seq
  const count = (p: string) => {
    let c = 0
    for (let i = 0; i + p.length <= hay.length; i++) if (hay.startsWith(p, i)) c++
    return c
  }
  return count(probe) + count(revComp(probe))
}

describe('new primers for a selected region', () => {
  it('forward is the start of the region, reverse the reverse complement of its end, product = region', () => {
    const seq = randomBases(3000, 20261120)
    const region = { start: 500, end: 900 }
    const d = designRegionPrimers(seq, true, region)
    expect(d.ok).toBe(true)
    if (!d.ok) return
    const bases = regionBases(seq, region.start, region.end)
    expect(d.length).toBe(bases.length)
    expect(bases.startsWith(d.forward.sequence)).toBe(true) // the 5' end of the forward primer is the first base of the region
    expect(bases.endsWith(revComp(d.reverse.sequence))).toBe(true) // the 5' end of the reverse primer pairs with the last base
    expect(d.forward.sequence.length).toBeGreaterThanOrEqual(DEFAULT_RULES.minAnnealLen)
    expect(d.reverse.sequence.length).toBeGreaterThanOrEqual(DEFAULT_RULES.minAnnealLen)
  })

  it("the 3' end of each primer occurs once on the whole construct, both strands", () => {
    const seq = randomBases(3000, 424242)
    const d = designRegionPrimers(seq, false, { start: 100, end: 700 })
    expect(d.ok).toBe(true)
    if (!d.ok) return
    for (const p of [d.forward, d.reverse]) expect(occurrences(seq, false, p.sequence.slice(-12))).toBe(1)
  })

  it("a construct above the length where the uniqueness of a 3' end is counted from a k-mer table gives the same kind of answer", () => {
    const seq = randomBases(60000, 31337) // 60 kb: past KMER_TABLE_FROM (20 kb) of cloning/pcrSim.ts
    const region = { start: 20000, end: 21500 }
    const d = designRegionPrimers(seq, true, region)
    expect(d.ok).toBe(true)
    if (!d.ok) return
    for (const p of [d.forward, d.reverse]) expect(occurrences(seq, true, p.sequence.slice(-12))).toBe(1)
    expect(regionBases(seq, region.start, region.end).startsWith(d.forward.sequence)).toBe(true)
  })

  it('a region across the origin of a circle is one stretch of the size it has', () => {
    const seq = randomBases(2000, 7)
    const region = { start: 1900, end: 150 }
    const d = designRegionPrimers(seq, true, region)
    expect(d.ok).toBe(true)
    if (!d.ok) return
    const bases = regionBases(seq, region.start, region.end)
    expect(rangeLength(region.start, region.end, seq.length)).toBe(251)
    expect(d.length).toBe(251)
    expect(bases.startsWith(d.forward.sequence)).toBe(true)
    expect(bases.endsWith(revComp(d.reverse.sequence))).toBe(true)
  })

  it('a selection too short for two primers is refused with the sizes', () => {
    const seq = randomBases(1000, 11)
    const d = designRegionPrimers(seq, false, { start: 10, end: 30 })
    expect(d.ok).toBe(false)
    if (d.ok) return
    expect(d.reason).toContain('21 nt')
    expect(d.reason).toContain(`${minDesignRegion()} nt`)
    // the limit is the one the check makes: exactly two shortest annealing parts is accepted, one base less is not
    const edge = minDesignRegion()
    expect(designRegionPrimers(seq, false, { start: 10, end: 10 + edge - 2 }).ok).toBe(false)
  })

  it('a selection across the origin of a LINEAR construct is refused, outside the construct too', () => {
    const seq = randomBases(1000, 13)
    const across = designRegionPrimers(seq, false, { start: 800, end: 100 })
    expect(across.ok).toBe(false)
    if (!across.ok) expect(across.reason).toMatch(/linear/i)
    expect(designRegionPrimers(seq, true, { start: 10, end: 1000 }).ok).toBe(false)
    expect(designRegionPrimers('', true, { start: 0, end: 0 }).ok).toBe(false)
  })

  it('reuses an oligo of the tables that already is the edge primer, under its own name; a longer one at the edge is reused too', () => {
    const seq = randomBases(3000, 20261120)
    const region = { start: 500, end: 900 }
    const bare = designRegionPrimers(seq, true, region)
    expect(bare.ok).toBe(true)
    if (!bare.ok) return
    const d = designRegionPrimers(seq, true, region, [
      { name: 'oDC101', sequence: bare.forward.sequence },
      { name: 'oDC102', sequence: bare.reverse.sequence },
    ])
    expect(d.ok).toBe(true)
    if (!d.ok) return
    expect(d.forward.existingName).toBe('oDC101')
    expect(d.reverse.existingName).toBe('oDC102')

    const bases = regionBases(seq, region.start, region.end)
    const tpl = { seq, circular: true, offset: region.start, length: bases.length }
    // the shortest of several oligos at the edge wins; one that starts 1 nt inside the region does not sit at the edge
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'long', sequence: bases.slice(0, 30) }, { name: 'short', sequence: bases.slice(0, 22) }])?.existingName).toBe('short')
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'shifted', sequence: bases.slice(1, 30) }])).toBeNull()
    // too short to count as an existing oligo, or carrying an ambiguous base
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'tiny', sequence: bases.slice(0, 15) }])).toBeNull()
    expect(existingEdgeOligo(tpl, 'forward', [{ name: 'degenerate', sequence: `${bases.slice(0, 21)}N` }])).toBeNull()
    // reverse: the oligo is the reverse complement of the region's end
    expect(existingEdgeOligo(tpl, 'reverse', [{ name: 'rev', sequence: revComp(bases.slice(-24)) }])?.existingName).toBe('rev')
  })

  it('the pair gives ONE product of exactly the region, with both sites on its edges, by the PCR code (a reading that shares nothing with the design)', () => {
    // 60 regions on circular and linear constructs, also across the origin; every pair must simulate to the region and nothing else
    let checked = 0
    for (let i = 0; i < 60; i++) {
      const n = 1500 + (i % 5) * 700
      const seq = randomBases(n, 1000 + i)
      const circular = i % 3 !== 0
      const len = 60 + ((i * 37) % 500)
      const start = (i * 211) % n
      const wraps = circular && start + len > n
      const end = wraps ? start + len - n - 1 : start + len - 1
      if (!circular && end >= n) continue
      const region = { start, end }
      const d = designRegionPrimers(seq, circular, region)
      expect(d.ok, `${i}: ${JSON.stringify(region)}`).toBe(true)
      if (!d.ok) continue
      const pair = pairOfDesign(d, region, n, 'f', 'r')
      const sim = simulatePair(seq, circular, pair, 12)
      expect(sim.intended, `${i}: intended product`).not.toBeNull()
      expect(sim.intended?.length, `${i}: size`).toBe(len)
      expect(sim.products.map((a) => a.length), `${i}: products`).toEqual([len])
      expect(sim.intended?.fwdSite.pos3).toBe(((start + d.forward.sequence.length - 1) % n) + 1)
      expect(sim.intended?.revSite.pos3).toBe((((end - d.reverse.sequence.length + 1) % n) + n) % n + 1)
      // the same primers read straight off the construct
      const bases = regionBases(seq, start, end)
      expect(bases.startsWith(d.forward.sequence)).toBe(true)
      expect(bases.endsWith(revComp(d.reverse.sequence))).toBe(true)
      checked++
    }
    expect(checked).toBeGreaterThan(40)
  })

  it('the two primers never overlap: in a short selection the second takes only the room the first leaves (the PCR makes no product from crossed 3\' ends)', () => {
    // 1500 nt construct 1000, selection 0..59: designed independently the two primers were 25 + 37 nt = 62 > 60 and inSilicoPcr found no product
    const seq = randomBases(1500, 1000)
    const d = designRegionPrimers(seq, false, { start: 0, end: 59 })
    expect(d.ok).toBe(true)
    if (!d.ok) return
    expect(d.forward.sequence.length + d.reverse.sequence.length).toBeLessThanOrEqual(60)
    const sim = simulatePair(seq, false, pairOfDesign(d, { start: 0, end: 59 }, 1500, 'f', 'r'), 12)
    expect(sim.intended?.length).toBe(60)
    // a selection no pair of rule-passing primers fits in is refused, saying what was checked: the overlap, not a rule
    const tight = designRegionPrimers(seq, false, { start: 0, end: minDesignRegion() - 1 })
    if (!tight.ok) expect(tight.reason).toMatch(/without overlapping/)
    else expect(tight.forward.sequence.length + tight.reverse.sequence.length).toBeLessThanOrEqual(minDesignRegion())
  })

  it('names the rule when an end cannot be designed at all, not the overlap (a construct whose every 3\' end repeats)', () => {
    // 2 x the same 300 nt: no 3' end of the selection is unique on the construct
    const unit = randomBases(300, 99)
    const d = designRegionPrimers(unit + unit, false, { start: 0, end: 299 })
    expect(d.ok).toBe(false)
    if (d.ok) return
    expect(d.reason).toMatch(/^No forward primer at the start of the selection: no annealing part of 20 to 120 nt passes \(.*not unique/)
    expect(d.reason).not.toMatch(/overlapping/)
  })

  it('a primer that cannot meet the G/C rules is labelled with the rule it misses, not refused', () => {
    // an AT-only region of 80 nt inside a random construct: no annealing part carries 10 G/C
    const flank = randomBases(400, 5)
    const at = 'ATTAATAATTTAATATTAAATTATATAATTAATATATAATTATAAATATTAATTAATAATATTAATATAATTATTAATAAT'.slice(0, 80)
    const seq = flank + at + flank.split('').reverse().join('')
    const d = designRegionPrimers(seq, false, { start: 400, end: 479 })
    expect(d.ok).toBe(true)
    if (!d.ok) return
    expect(d.forward.notes?.join(' ')).toMatch(/G\/C/)
    expect(designNotes(d.forward).join(' ')).toMatch(/G\/C/) // what the window shows under the table
    expect(designNotes({ ...d.forward, notes: undefined, relaxedTo: 14 })[0]).toMatch(/more than 11 nt \(up to 14 nt\)/)
  })
})

// The chain of the Design part, RUN with the functions Custom cloning's Oligos section uses (cloning/oligoListActions.ts): the designed primers are numbered after the chosen list, written
// into it, and a primer the list holds afterwards is reused under that name by the next design. The real files and an independent reader of them: dev/oligo-tables/oligo-numbering-end-to-end-gate.mjs.
describe('the designed primers are named and entered like the oligos of Custom cloning', () => {
  const listOf = (names: Array<[string, string]>): StoredOligoTable => ({
    name: 'oDC_list.xlsx',
    path: 'C:\\lists\\oDC_list.xlsx',
    parse: { oligos: names.map(([name, sequence]) => ({ name, sequence })), skipped: 0, sheetName: 'Sheet1' },
  })
  const seq = randomBases(3000, 20261120)
  const region = { start: 500, end: 900 }

  it('Number oligos gives the two new primers the next free numbers; Add writes them under those names; the next design finds them in the list', async () => {
    const held: Array<[string, string]> = [['oDC001', 'ACGTACGTACGTACGTACGTAC'], ['oDC002', 'TTGCATTGCATTGCATTGCATT']]
    const list = listOf(held)
    const first = designRegionPrimers(seq, true, region, list.parse.oligos)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const news = [first.forward, first.reverse].map((p) => ({ sequence: p.sequence }))
    const given = new Map<string, string>()
    const said = await numberNewOligos({ chosen: list, refreshFiles: async () => [list], newOligos: news, rename: (s, n) => given.set(s, n) })
    expect(said.level).toBe('success')
    expect(given.get(first.forward.sequence)).toBe('oDC003')
    expect(given.get(first.reverse.sequence)).toBe('oDC004')

    // Add: the new oligos go into the file under those names
    const written: Oligo[][] = []
    const primers = [first.forward, first.reverse].map((p) => ({ name: given.get(p.sequence)!, sequence: p.sequence }))
    const res = await addNewOligosToList({
      chosen: list,
      refreshFiles: async () => [list],
      primers,
      newOligos: primers,
      write: async (_e, oligos) => (written.push(oligos), { kind: 'file', backup: 'x.bak', report: { filled: [], appended: oligos.map((o, i) => ({ name: o.name, row: 3 + i })), already: [], conflicts: [], sheet: 'Sheet1', nameColumn: 'A', seqColumn: 'B' } } as OligoTableWrite),
    })
    expect(res.level).toBe('success')
    expect(written[0].map((o) => o.name)).toEqual(['oDC003', 'oDC004'])
    expect(written[0].map((o) => o.sequence)).toEqual([first.forward.sequence, first.reverse.sequence])

    // the list now holds them: the next design reuses them, under their names, and there is nothing new to number or add
    const after = listOf([...held, ['oDC003', first.forward.sequence], ['oDC004', first.reverse.sequence]])
    const again = designRegionPrimers(seq, true, region, after.parse.oligos)
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.forward.existingName).toBe('oDC003')
    expect(again.reverse.existingName).toBe('oDC004')
  })

  it('writes nothing while a primer is named like another oligo of the list with another sequence', async () => {
    const first = designRegionPrimers(seq, true, region)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const list = listOf([['oDC001', 'ACGTACGTACGTACGTACGTAC']])
    let writes = 0
    const primers = [{ name: 'oDC001', sequence: first.forward.sequence }, { name: 'oDC002', sequence: first.reverse.sequence }]
    const m = await addNewOligosToList({ chosen: list, refreshFiles: async () => [list], primers, newOligos: primers, write: async () => (writes++, { kind: 'none', why: '' }) })
    expect(m.level).toBe('warning')
    expect(m.text).toMatch(/oDC001 is named like another oligo/)
    expect(writes).toBe(0)
  })
})
