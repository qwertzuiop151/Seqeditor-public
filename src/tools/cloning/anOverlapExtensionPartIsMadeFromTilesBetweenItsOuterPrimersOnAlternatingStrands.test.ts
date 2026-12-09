// A part made by overlap extension is built from tiles that overlap by one unique window of 20 nt and amplified with its two outer primers (the primers the planner designs for any part, which
// carry the junction tails). The strands alternate along F, T1 ... Tk, R, so k is even; two oligos of one strand never overlap; every window is unique on the finished construct AND in the pool of the tube;
// every oligo is at most 120 nt and its 3' end carries the clamp. The expectations below are counted here, on the strings, never read back from the designer.
import { describe, expect, it } from 'vitest'
import { designTiles, forwardPairing, regionOf, reversePairing, simulateOverlapExtension, uniqueWindows, type Pairing, type TileDesign } from './overlapExtension'
import { planCloning } from './planCloning'
import { clearOf } from './madeParts'
import { productOfPlan } from './cloningProduct'
import { planTemplates } from './planTemplates'
import { templateLabel } from './cloningViewModel'
import { randomDna, part, rc, sameWayOverlaps } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningRules } from './cloningTypes'

const count = (hay: string, q: string): number => {
  let n = 0
  for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + 1)) n++
  return n
}
/** How often a window or its reverse complement occurs on a ring (both strands, overlapping hits counted). */
const onRing = (ring: string, q: string): number => count(ring + ring.slice(0, q.length - 1), q) + (rc(q) === q ? 0 : count(ring + ring.slice(0, q.length - 1), rc(q)))
const gc = (s: string) => [...s].filter((c) => c === 'G' || c === 'C').length

interface Setup {
  part: string
  target: string
  forward: { sequence: string; pairing: Pairing }
  reverse: { sequence: string; pairing: Pairing }
}

/** A part of `len` random bases in a construct, with two outer primers of the planners' shape (a tail of 7 nt and an annealing part of 23 and 24 nt). */
function setupOf(len: number, seed: number, over: { fAnn?: number; rAnn?: number; part?: string; target?: (p: string) => string } = {}): Setup {
  const bases = over.part ?? randomDna(len, seed)
  const others = randomDna(1500, seed + 1000)
  const target = over.target ? over.target(bases) : others.slice(0, 700) + bases + others.slice(700)
  const fAnn = bases.slice(0, over.fAnn ?? 23)
  const rAnn = rc(bases.slice(bases.length - (over.rAnn ?? 24)))
  const F = `GGTCTCA${fAnn}`
  const R = `GGTCTCA${rAnn}`
  return { part: bases, target, forward: { sequence: F, pairing: forwardPairing(bases, F, fAnn)! }, reverse: { sequence: R, pairing: reversePairing(bases, R, rAnn)! } }
}

const tiled = (s: Setup, rules: CloningRules = DEFAULT_RULES): TileDesign => {
  const r = designTiles({ ...s, rules })
  if (!r.ok) throw new Error(`blocked: ${r.blocker}`)
  return r.design
}

describe('the tiles of an overlap-extension part', () => {
  // (seeds whose parts have a tiling that keeps the clamp at both ends: where none exists the tiling is taken with the miss labelled, see the next group)
  for (const [len, seed, k, within] of [[150, 5, 2, 100], [300, 7, 4, 100], [480, 4, 6, 100]] as const) {
    describe(`${len} bp`, () => {
      const s = setupOf(len, seed)
      const d = tiled(s)
      const W = DEFAULT_RULES.tileOverlap
      const fe = s.forward.pairing.end - s.forward.pairing.start
      const rs = s.reverse.pairing.start - s.forward.pairing.start

      it(`takes the fewest tiles whose longest oligo is within the preferred 100 nt: ${k}, an even count`, () => {
        expect(d.tiles).toHaveLength(k)
        expect(k % 2).toBe(0)
        expect(d.longest).toBeLessThanOrEqual(within)
      })

      it('lets the strands alternate along F, T1 ... Tk, R: the forward primer on the top strand, the first tile and every second one on the bottom strand, the reverse primer on the bottom strand', () => {
        expect(d.tiles.map((t) => t.strand)).toEqual(d.tiles.map((_, i) => (i % 2 === 0 ? -1 : 1)))
        expect(d.tiles[d.tiles.length - 1].strand).toBe(1) // the last tile is on the strand opposite to the reverse primer, whose strand is the bottom one
      })

      it('cuts every tile from the window before it to the end of the window behind it, from the right strand', () => {
        expect(d.windows).toHaveLength(k + 1)
        d.tiles.forEach((t, i) => {
          expect(t.start).toBe(d.windows[i])
          expect(t.end).toBe(d.windows[i + 1] + W)
          const top = d.region.slice(t.start, t.end)
          expect(t.sequence).toBe(t.strand === 1 ? top : rc(top))
        })
      })

      it('makes every overlap one unique window of 20 nt: once on the finished construct and once in the pool of the tube, both strands, overlapping hits counted', () => {
        const tails = [s.forward.pairing.tail, s.reverse.pairing.tail]
        for (const w of d.windows) {
          const q = d.region.slice(w, w + W)
          expect(q).toHaveLength(20)
          expect(onRing(s.target, q), `${q} on the construct`).toBe(1)
          const pool = count(d.region, q) + count(d.region, rc(q)) + tails.reduce((n, t) => n + count(t, q) + count(t, rc(q)), 0)
          expect(pool, `${q} in the pool`).toBe(1)
        }
      })

      it('keeps every oligo at most 120 nt, every tile at least two overlaps long, and the 3\' end of every tile with 3 G/C in its last five nt', () => {
        for (const t of d.tiles) {
          expect(t.sequence.length).toBeLessThanOrEqual(120)
          expect(t.sequence.length).toBeGreaterThanOrEqual(2 * W)
          expect(gc(t.sequence.slice(-5)), `tile ${t.index}`).toBeGreaterThanOrEqual(3)
        }
      })

      it('never lets two oligos of one strand overlap, and keeps consecutive windows at least one overlap apart', () => {
        for (let i = 1; i < d.windows.length; i++) expect(d.windows[i] - d.windows[i - 1]).toBeGreaterThanOrEqual(W)
        // the oligos along the region: F [0, fe) on the top strand, the tiles, R [rs, n) on the bottom strand
        const oligos = [{ strand: 1, start: 0, end: fe }, ...d.tiles.map((t) => ({ strand: t.strand, start: t.start, end: t.end })), { strand: -1, start: rs, end: d.region.length }]
        for (const [i, a] of oligos.entries()) {
          for (const b of oligos.slice(i + 1)) if (a.strand === b.strand) expect(Math.min(a.end, b.end) - Math.max(a.start, b.start), `two oligos of strand ${a.strand}`).toBeLessThanOrEqual(0)
        }
      })

      it('covers the whole region, the first tile inside the footprint of F and the last inside the footprint of R', () => {
        expect(d.tiles[0].start + W).toBeLessThanOrEqual(fe)
        expect(d.tiles[d.tiles.length - 1].end).toBeGreaterThanOrEqual(rs + W)
        const covered = new Array<boolean>(d.region.length).fill(false)
        for (const [a, b] of [[0, fe], ...d.tiles.map((t) => [t.start, t.end]), [rs, d.region.length]]) for (let i = a; i < b; i++) covered[i] = true
        expect(covered.every(Boolean)).toBe(true)
      })

      it('assembles in the simulation: the whole region on both strands and nothing that is no stretch of it', () => {
        const { region, forwardEnd, reverseStart } = regionOf(s.part, s.forward.pairing, s.reverse.pairing)
        const sim = simulateOverlapExtension([{ sequence: region.slice(0, forwardEnd) }, { sequence: rc(region.slice(reverseStart)) }, ...d.tiles.map((t) => ({ sequence: t.sequence }))], region, W)
        expect(sim.fullLength).toBe(true)
        expect(sim.strangers).toEqual([])
      })
    })
  }

  it('is chosen by the fewest tiles within 100 nt, then the fewest within 120: a part of 600 bp has no tiling under 100 and takes the six tiles that stay within 120', () => {
    const wide: CloningRules = { ...DEFAULT_RULES, maxOverlapExtensionPart: 700 }
    const d = tiled(setupOf(600, 1), wide)
    expect(d.tiles).toHaveLength(6)
    expect(d.longest).toBeGreaterThan(100)
    expect(d.longest).toBeLessThanOrEqual(120)
  })

  it('takes the shortest longest oligo among the tilings of one count, then the smallest sum of lengths', () => {
    // the best of ALL tilings of two tiles of a 150 bp part, found here by trying every pair of windows (a different program from the one that chose)
    const s = setupOf(150, 5)
    const d = tiled(s)
    const { region, forwardEnd: fe, reverseStart: rs } = regionOf(s.part, s.forward.pairing, s.reverse.pairing)
    const W = 20
    const ok = new Set(uniqueWindows(region, s.target, [s.forward.pairing.tail, s.reverse.pairing.tail], W).starts)
    const left5 = (w: number) => gc(region.slice(w, w + 5)) >= 3
    const right5 = (w: number) => gc(region.slice(w + W - 5, w + W)) >= 3
    let best: { longest: number; sum: number } | null = null
    for (const w0 of ok) for (const w1 of ok) for (const w2 of ok) {
      if (!(w0 + W <= fe && left5(w0) && w1 >= fe && w1 + W <= rs && w1 - w0 >= W && w2 >= rs && w2 + W <= region.length && w2 - w1 >= W && right5(w2))) continue
      const lengths = [w1 + W - w0, w2 + W - w1]
      const cand = { longest: Math.max(...lengths), sum: lengths[0] + lengths[1] }
      if (!best || cand.longest < best.longest || (cand.longest === best.longest && cand.sum < best.sum)) best = cand
    }
    expect(best).not.toBeNull()
    expect({ longest: d.longest, sum: d.tiles.reduce((n, t) => n + t.sequence.length, 0) }).toEqual(best)
  })

  it('allows more than one cut in one unique run: a part that is unique throughout is one run and is cut at five windows', () => {
    const s = setupOf(300, 7)
    const { region } = regionOf(s.part, s.forward.pairing, s.reverse.pairing)
    const { starts } = uniqueWindows(region, s.target, [s.forward.pairing.tail, s.reverse.pairing.tail], 20)
    const runs = starts.filter((w, i) => i === 0 || starts[i - 1] !== w - 1).length
    expect(runs).toBe(1)
    expect(tiled(s).windows.length).toBeGreaterThan(runs)
  })

  it('never cuts inside a repeat of the part: no window of the tiling lies wholly in either copy of a 40 nt stretch that the part holds twice', () => {
    const repeat = randomDna(40, 99)
    const bases = randomDna(110, 21) + repeat + randomDna(90, 22) + repeat + randomDna(100, 23)
    const s = setupOf(0, 8, { part: bases })
    const d = tiled(s)
    const at = [110, 240]
    for (const w of d.windows) for (const r of at) expect(w >= r && w + 20 <= r + 40, `window ${w} lies in the repeat at ${r}`).toBe(false)
  })

  it('counts the occurrences of a window with the overlapping ones: 20 bases of A inside a run of 30 occur 11 times and are no unique window', () => {
    const bases = randomDna(60, 31) + 'A'.repeat(30) + randomDna(60, 32)
    const { starts, rejected } = uniqueWindows(bases, bases, [], 20)
    expect(starts.filter((w) => bases.slice(w, w + 20) === 'A'.repeat(20))).toEqual([])
    expect(rejected.construct).toBeGreaterThanOrEqual(11)
  })

  it('judges a window on the pool of the tube as well: a stretch that a tail of an outer primer holds is no window', () => {
    const bases = randomDna(200, 41)
    const tail = 'GGTCTCA' + bases.slice(100, 120)
    const free = uniqueWindows(bases, bases, [], 20)
    const withTail = uniqueWindows(bases, bases, [tail], 20)
    expect(free.starts).toContain(100)
    expect(withTail.starts).not.toContain(100)
    expect(withTail.rejected.pool).toBeGreaterThan(0)
  })
})

describe('the clamp of the 3\' end of a tile', () => {
  // seed 1: every start of the first tile that the forward primer allows (four) ends in a stretch of the part with fewer than 3 G/C in five nt, so no tiling keeps the clamp
  const s = setupOf(300, 1)

  it('is required where the rules are strict: no tiling is made where the first or the last tile cannot keep it', () => {
    const r = designTiles({ ...s, rules: DEFAULT_RULES })
    expect(r.ok).toBe(false)
  })

  it('is a label where the misses are accepted: the best tiling is taken and each tile that misses says so, with its G/C', () => {
    const r = designTiles({ ...s, rules: { ...DEFAULT_RULES, allowRuleMisses: true } })
    if (!r.ok) throw new Error(r.blocker)
    const missing = r.design.tiles.filter((t) => gc(t.sequence.slice(-5)) < 3)
    expect(missing.length).toBeGreaterThan(0)
    expect(r.design.notes).toHaveLength(missing.length)
    for (const t of missing) expect(r.design.notes).toContain(`tile ${t.index}: the last five nt carry ${gc(t.sequence.slice(-5))} G/C (minimum 3)`)
  })

  it('is kept wherever a tiling can keep it: the tiling that keeps it is chosen even where a shorter one misses it', () => {
    // setupOf(300, 7) has a tiling with the clamp at every 3' end; with the clamp not asked the longest oligo is no longer than with it, and the tiling WITH it is the one taken
    const kept = tiled(setupOf(300, 7))
    expect(kept.tiles.every((t) => gc(t.sequence.slice(-5)) >= 3)).toBe(true)
    const r = designTiles({ ...setupOf(300, 7), rules: { ...DEFAULT_RULES, allowRuleMisses: true } })
    if (!r.ok) throw new Error(r.blocker)
    expect(r.design.windows).toEqual(kept.windows)
    expect(r.design.notes).toEqual([])
  })
})

describe('a part that cannot be tiled is a blocker with its number, never a crash and never one silent oligo', () => {
  const blocked = (s: Setup, rules: CloningRules = DEFAULT_RULES) => {
    const r = designTiles({ ...s, rules })
    if (r.ok) throw new Error('the part was tiled')
    return r
  }

  it('says how far a part is over the longest that overlap extension makes', () => {
    expect(blocked(setupOf(520, 5)).blocker).toBe('the part is 520 bp, 20 bp over the limit of 500 bp')
  })

  it('names an open or ambiguous base by its place', () => {
    const bases = randomDna(300, 51)
    const withN = bases.slice(0, 150) + 'N' + bases.slice(151)
    expect(blocked(setupOf(0, 9, { part: withN })).blocker).toBe('an open or ambiguous base lies at position 151 of the part')
  })

  it('says that the two outer primers leave too little room between them', () => {
    expect(blocked(setupOf(50, 5)).blocker).toMatch(/leave 3 bp between them, less than the 20 bp that two tiles need to overlap in \(the part is 50 bp\)/)
  })

  it('says that no window is unique where the part stands twice in the construct, with the numbers of what was rejected', () => {
    const r = blocked(setupOf(200, 5, { target: (p) => randomDna(500, 77) + p + randomDna(300, 78) + p + randomDna(200, 79) }))
    expect(r.blocker).toMatch(/no window of 20 nt is unique/)
    expect(r.blocker).toMatch(/0 of 1\d\d windows of 20 nt are unique on the construct and in the pool \(\d+ occur more than once on the construct/)
  })

  it('says how long the oligos would have to be where no tiling keeps them within 120 nt', () => {
    const wide: CloningRules = { ...DEFAULT_RULES, maxOverlapExtensionPart: 900, allowRuleMisses: true }
    const r = blocked(setupOf(700, 5), wide)
    expect(r.blocker).toMatch(/^no tiling of 700 bp within the limits: the longest oligo of a tiling with 2, 4 or 6 tiles is at least \d+ nt, \d+ nt over the limit of 120 nt$/)
    const n = Number(/is at least (\d+) nt, (\d+) nt over/.exec(r.blocker)![1])
    expect(n - Number(/is at least \d+ nt, (\d+) nt over/.exec(r.blocker)![1])).toBe(120)
  })

  it('says, where the clamp is required and no chain of windows keeps it, that the clamp and the spacing leave no chain', () => {
    const r = blocked(setupOf(300, 1))
    expect(r.blocker).toMatch(/^no tiling of 300 bp within the limits: no chain of windows with the clamp and the spacing fits between the two outer primers \(\d+ unique windows\)$/)
  })
})

describe('an overlap-extension part in a plan', () => {
  const source = randomDna(3000, 61)
  const cassette = (len: number): CloningPart => ({ id: 'X', name: 'Cassette', sequence: source.slice(1000, 1000 + len), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' })
  const parts = (len: number): CloningPart[] => [part('A', 600, 1), cassette(len), part('B', 600, 3), part('C', 600, 4)]

  describe.each(['typeIIS', 'gibson'] as const)('%s', (chemistry) => {
    const plan = planCloning(parts(300), { chemistry, typeIIS: { stages: 'single' }, gibson: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason}`)

    it('is a clean plan whose PCR of the part runs on the part itself, not on its source', () => {
      expect(plan.verification.circleEqualsTarget).toBe(true)
      expect(plan.verification.problems).toEqual([])
      const x = plan.amplicons.find((a) => a.moleculeId === 'X')!
      expect(x.made).toBeUndefined()
      expect(planTemplates(plan, parts(300)).get('X')?.seq).toBe(cassette(300).sequence)
      expect(templateLabel(plan, [], x)).toBe('assembled from 4 oligos')
    })

    it('has the tiles among the oligos of the plan, numbered on from the planners\' own, on alternating strands, with no Tm', () => {
      const made = plan.made!.find((m) => m.id === 'X')!
      expect(made).toMatchObject({ mode: 'overlap', name: 'Cassette' })
      expect(made.oligos).toHaveLength(4)
      const tiles = made.oligos.map((i) => plan.primers[i])
      expect(tiles.map((t) => t.direction)).toEqual(['reverse', 'forward', 'reverse', 'forward'])
      expect(tiles.map((t) => t.name)).toEqual(['Primer 9', 'Primer 10', 'Primer 11', 'Primer 12'])
      for (const t of tiles) {
        expect(t.tm).toBeNull()
        expect(t.madeFor).toBe('overlap')
        expect(t.sequence.length).toBeLessThanOrEqual(120)
        expect(t.purpose).toMatch(/^Cassette, tile \d of 4, (top|bottom) strand \(overlap extension\)$/)
      }
    })

    // The lab's protocol (30.11.2026): the overlap extension IS the PCR. All the oligos go into one PCR, the tiles diluted 1:100 and the two outer primers at working concentration; the product of that PCR is the
    // part itself. So the steps name the part ONCE, in the PCR line of its tube, with the tiles beside its two primers: no step of its own that assembles the tiles and no second amplification.
    it('says in its steps that ONE PCR makes it: the tiles diluted 1:100 beside the two outer primers at working concentration, in the PCR line of its tube, and no step of its own for the assembly', () => {
      const reactions = plan.stages.flatMap((s) => s.reactions)
      expect(reactions.find((r) => r.name === 'Cassette: overlap extension'), 'no step of its own').toBeUndefined()
      const entry = 'Cassette: Primer 3 + Primer 4 at working concentration with Primer 9 + Primer 10 + Primer 11 + Primer 12 diluted 1:100 (overlap extension)'
      const pcrLines = reactions.filter((r) => /: PCR$/.test(r.name))
      expect(pcrLines.filter((r) => r.text.split('; ').includes(entry))).toHaveLength(1)
      // the part is named once in all the steps, and neither of its primers stands in a second reaction
      expect(reactions.map((r) => r.text).join(' | ').match(/Cassette: Primer 3/g)).toHaveLength(1)
      expect(reactions.map((r) => r.text).join(' | ')).not.toMatch(/and amplify with/)
    })

    /** The pool of the tube as the plan holds it: the outer primers where they pair with the part, and the tiles. */
    const poolOf = (tiles: string[]) => {
      const x = cassette(300).sequence
      const [f, r] = [plan.primers[2], plan.primers[3]]
      const { region, forwardEnd, reverseStart } = regionOf(x, forwardPairing(x, f.sequence, f.annealing)!, reversePairing(x, r.sequence, r.annealing)!)
      return { region, strands: [{ sequence: region.slice(0, forwardEnd) }, { sequence: rc(region.slice(reverseStart)) }, ...tiles.map((sequence) => ({ sequence }))] }
    }

    it('assembles its tiles with the outer primers: the part forms and nothing else', () => {
      const { region, strands } = poolOf(plan.made![0].oligos.map((i) => plan.primers[i].sequence))
      const sim = simulateOverlapExtension(strands, region, 20)
      expect(sim.fullLength).toBe(true)
      expect(sim.strangers).toEqual([])
    })

    it('fails the simulation when a tile is wrong: one base of a window changed and the part no longer forms', () => {
      const tiles = plan.made![0].oligos.map((i) => plan.primers[i].sequence)
      const broken = tiles.map((t, i) => (i === 1 ? t.slice(0, 5) + (t[5] === 'A' ? 'C' : 'A') + t.slice(6) : t))
      const { region, strands } = poolOf(broken)
      const sim = simulateOverlapExtension(strands, region, 20)
      expect(sim.fullLength && sim.strangers.length === 0).toBe(false)
    })

    it('keeps the annotations of the part\'s source in the product', () => {
      const product = productOfPlan(plan, 'product', [], [{ id: 'X', annotations: [{ name: 'inside', type: 'misc_feature', start: 100, end: 160, strand: 1, qualifiers: {} }] }])
      const f = product.features.find((x) => x.name === 'inside')!
      const start = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.id === 'X')!.start
      expect(f.start).toBe(start + 100)
      expect(product.sequence.slice(f.start, f.end + 1)).toBe(cassette(300).sequence.slice(100, 161))
    })

    it('keeps the rule of the lab that no two oligos point the same way over the same bases: the tiles, the outer primers and the primers of the neighbours', () => {
      expect(sameWayOverlaps(plan.primers, plan.target, chemistry === 'typeIIS' ? 4 : 3)).toEqual([])
    })
  })

  describe('a Gibson plan', () => {
    const plan = planCloning(parts(300), { chemistry: 'gibson', gibson: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason}`)
    const x = cassette(300).sequence

    it('carries the overlap with each neighbour on the outer primer of the part itself, which keeps the neighbour\'s primer from pointing the same way as a tile over the same bases', () => {
      const [f, r] = [plan.primers[2], plan.primers[3]]
      const [left, right] = [plan.junctions.find((j) => j.index === 0)!, plan.junctions.find((j) => j.index === 1)!]
      expect(f.sequence.startsWith(left.sequence)).toBe(true)
      expect(r.sequence.startsWith(rc(right.sequence))).toBe(true)
      const own = new Set([2, 3, ...plan.made![0].oligos])
      plan.primers.forEach((o, i) => {
        if (own.has(i)) return
        expect(o.sequence.includes(rc(x.slice(0, 20))), `${o.name} carries the start of the part`).toBe(false)
        expect(o.sequence.includes(x.slice(-20)), `${o.name} carries the end of the part`).toBe(false)
      })
    })

    it('plans two parts made by overlap extension side by side: both are tiled and the circle closes (the junction between them has no carrier that keeps the rule, so no side is restricted)', () => {
      const second: CloningPart = { id: 'Y', name: 'Second', sequence: randomDna(300, 777), madeBy: 'overlap' }
      const both = planCloning([part('A', 600, 1), cassette(300), second, part('B', 600, 3)], { chemistry: 'gibson', gibson: { stages: 'single' } })
      if (isFailure(both)) throw new Error(`no plan: ${both.reason}`)
      expect(both.verification.circleEqualsTarget).toBe(true)
      expect(both.made?.map((m) => m.id)).toEqual(['X', 'Y'])
    })
  })

  it('refuses a part over 500 bp with the number, and offers no PCR of its own for it', () => {
    const plan = planCloning(parts(520), { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    expect(isFailure(plan) ? plan.reason : '').toBe('Cassette cannot be made by overlap extension: a part of 520 bp is longer than the 500 bp that overlap extension makes (by 20 bp)')
  })

  it('is no part that a neighbour carries, whatever its length: a part of 70 bp that has chosen overlap extension is tiled and has a PCR of its own', () => {
    const plan = planCloning(parts(70), { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.made?.[0].oligos).toHaveLength(2)
    expect(plan.parts.flatMap((s) => s.members ?? []).find((m) => m.id === 'X')?.carried).toBe(false)
    expect(plan.amplicons.map((a) => a.moleculeId)).toContain('X')
  })

  it('refuses a part shorter than two outer primers and two tiles need (60 bp), with the number', () => {
    const plan = planCloning(parts(55), { chemistry: 'gibson', gibson: { stages: 'single' } })
    expect(isFailure(plan) ? plan.reason : '').toBe('Cassette cannot be made by overlap extension: a part of 55 bp is shorter than the 60 bp that two outer primers and two tiles need')
  })

  it('names a part whose outer primers pair with it more than once: the failure says so and offers no button, and the part is not called too long to be carried', () => {
    // A tandem repeat has no unique 3' end at all. Since 08.12.2026 (issues #243 and #240) that no longer refuses an outer primer, whose label says how many sites its 3' end matches; what stops this
    // part is that the tiles cannot be placed between outer primers that pair with it at many places, and the failure names that.
    const repeat: CloningPart = { id: 'X', name: 'Cassette', sequence: 'CAGT'.repeat(50), madeBy: 'overlap' }
    const plan = planCloning([part('A', 600, 1), repeat, part('B', 600, 3), part('C', 600, 4)], { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    expect(isFailure(plan)).toBe(true)
    if (!isFailure(plan)) return
    expect(plan.reason).toBe('Cassette: an outer primer pairs with the part more than once, so the tiles cannot be placed between them')
    expect(plan.reason).not.toContain('too long to be carried')
    expect(plan.fixes).toBeUndefined()
  })

  it('labels a clamp that the end tile cannot keep (the part itself fixes those bases) instead of refusing the part: the miss is on the tile and in the warnings of the plan', () => {
    const source = randomDna(3000, 501)
    const x: CloningPart = { id: 'X', name: 'Cassette', sequence: source.slice(1000, 1300), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' }
    const plan = planCloning([part('A', 600, 1), x, part('B', 600, 3), part('C', 600, 4)], { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const tiles = plan.made![0].oligos.map((i) => plan.primers[i])
    expect(tiles.filter((t) => t.warning).map((t) => t.warning)).toEqual(['the last five nt carry 2 G/C (minimum 3)', 'the last five nt carry 2 G/C (minimum 3)'])
    expect(plan.warnings).toContain(`${tiles[0].name}: the last five nt carry 2 G/C (minimum 3)`)
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  it('is its own template: a repeat of its first 130 bases elsewhere in the construct it was cut from makes the PCR of the part on that construct bind twice, and not the PCR of the assembled part', () => {
    const base = randomDna(3000, 61)
    const stretch = base.slice(1000, 1300)
    const construct = base.slice(0, 2000) + stretch.slice(0, 130) + base.slice(2130)
    const asked = (madeBy?: 'overlap'): CloningPart => ({ id: 'X', name: 'Cassette', sequence: stretch, template: { sequence: construct, circular: true, start: 1000 }, ...(madeBy ? { madeBy } : {}) })
    const options = { chemistry: 'typeIIS', typeIIS: { stages: 'single' } } as const
    const byPcr = planCloning([part('A', 600, 1), asked(), part('B', 600, 3), part('C', 600, 4)], options)
    const byTiles = planCloning([part('A', 600, 1), asked('overlap'), part('B', 600, 3), part('C', 600, 4)], options)
    // by PCR on the construct: refused before 08.12.2026 (issues #243 and #240), now planned with the start primer labelled and the second product listed
    if (isFailure(byPcr)) throw new Error(byPcr.reason)
    expect(byPcr.primers.some((p) => p.template === 'Cassette' && /its 3′ end matches 2 sites of the template/.test(p.warning ?? ''))).toBe(true)
    expect(byPcr.verification.problems.some((s) => s.startsWith('Cassette: 2 PCR products'))).toBe(true)
    // by tiles: the part is its own template, nothing binds twice
    if (isFailure(byTiles)) throw new Error(byTiles.reason)
    expect(byTiles.primers.some((p) => (p.warning ?? '').includes('sites of the template'))).toBe(false)
    expect(byTiles.verification.problems).toEqual([])
  })
})

describe('the stretch of a part that its tiles may lie over (the primers of the neighbours carry the rest)', () => {
  // a ring of 1000 bases; the part stands at 100 to 300 (200 bp), the junction before it follows list part 0, the one behind it list part 1, three parts in the list
  const ring = 'A'.repeat(1000)
  const overhang = (afterPart: number, start: number, sequence = 'ACGT') => ({ afterPart, kind: 'overhang' as const, start, sequence })
  const plan = (...junctions: ReturnType<typeof overhang>[]) => ({ target: ring, junctions: junctions as never })
  const at = (...junctions: ReturnType<typeof overhang>[]) => clearOf(plan(...junctions), 1, 3, 100, 200)

  it('is the whole part where both windows lie in the neighbours', () => {
    expect(at(overhang(0, 96), overhang(1, 300))).toEqual({ from: 0, to: 200 })
  })

  it('leaves out the window and the bases before it where the window of the junction before the part lies inside it', () => {
    expect(at(overhang(0, 105), overhang(1, 300))).toEqual({ from: 9, to: 200 })
  })

  it('leaves out the window and the bases behind it where the window of the junction behind the part lies inside it', () => {
    expect(at(overhang(0, 96), overhang(1, 290))).toEqual({ from: 0, to: 190 })
  })

  it('counts the bases of a window that begins in the neighbour and ends inside the part', () => {
    expect(at(overhang(0, 98, 'ACGT'), overhang(1, 300))).toEqual({ from: 2, to: 200 })
  })

  it('takes nothing from a part for an overlap of a Gibson join: its outer primer carries that', () => {
    const overlap = (afterPart: number, start: number) => ({ afterPart, kind: 'overlap' as const, start, sequence: 'ACGTACGTACGTACGTACGT' })
    expect(clearOf({ target: ring, junctions: [overlap(0, 90), overlap(1, 290)] as never }, 1, 3, 100, 200)).toEqual({ from: 0, to: 200 })
  })

  it('reads a window across the origin of the ring: the part stands at 990 to 1190, its left window at 995', () => {
    expect(clearOf({ target: ring, junctions: [overhang(0, 995), overhang(1, 150)] as never }, 1, 3, 990, 200)).toEqual({ from: 9, to: 160 })
  })
})

describe('outer primers that pair over a long stretch', () => {
  // a long outer primer reaches far into the part, so the windows of the tiles next to it have room to start inside it: the second tile (on the strand of F) must start behind F, and the tile before
  // the last (on the strand of R) must end before R, or two oligos of one strand lie over the same bases
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`seed ${seed}: no two oligos of one strand overlap although F and R pair over 40 nt`, () => {
      const s = setupOf(300, seed, { fAnn: 40, rAnn: 40 })
      const r = designTiles({ ...s, rules: { ...DEFAULT_RULES, allowRuleMisses: true } })
      if (!r.ok) throw new Error(r.blocker)
      const d = r.design
      const fe = s.forward.pairing.end - s.forward.pairing.start
      const rs = s.reverse.pairing.start - s.forward.pairing.start
      const oligos = [{ strand: 1, start: 0, end: fe }, ...d.tiles.map((t) => ({ strand: t.strand, start: t.start, end: t.end })), { strand: -1, start: rs, end: d.region.length }]
      for (const [i, a] of oligos.entries()) {
        for (const b of oligos.slice(i + 1)) if (a.strand === b.strand) expect(Math.min(a.end, b.end) - Math.max(a.start, b.start), `two oligos of strand ${a.strand}`).toBeLessThanOrEqual(0)
      }
    })
  }
})

describe('the spacing of the windows and the windows that are no windows', () => {
  it.each([97, 98, 99])('keeps two windows of consecutive tiles at least one overlap apart: a region of %i bp has no tiling of tiles of at most 40 nt (windows 19 apart would fit, and lay two tiles of one strand over one base)', (len) => {
    const s = setupOf(len, 3, { fAnn: 20, rAnn: 20 })
    const r = designTiles({ ...s, rules: { ...DEFAULT_RULES, allowRuleMisses: true, maxPrimerLen: 40, maxTiles: 6 } })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.blocker).toMatch(new RegExp(`^no tiling of ${len} bp within the limits`))
  })

  it('makes the tiling of 100 bp at tiles of 40 nt, windows exactly one overlap apart (the region where the limit and the spacing leave one chain)', () => {
    const s = setupOf(100, 3, { fAnn: 20, rAnn: 20 })
    const r = designTiles({ ...s, rules: { ...DEFAULT_RULES, allowRuleMisses: true, maxPrimerLen: 40, maxTiles: 6 } })
    if (!r.ok) throw new Error(r.blocker)
    expect(r.design.windows).toEqual([0, 20, 40, 60, 80])
    expect(r.design.tiles.map((t) => t.sequence.length)).toEqual([40, 40, 40, 40])
  })

  it('takes a window that is its own reverse complement for no window: it would pair with itself, and it is counted among the rejected', () => {
    const half = 'GACTTCAGGA'
    const palindrome = half + rc(half)
    const region = randomDna(100, 5) + palindrome + randomDna(100, 6)
    const target = randomDna(500, 7) + region + randomDna(500, 8)
    const u = uniqueWindows(region, target, [], DEFAULT_RULES.tileOverlap)
    expect(u.rejected.palindromic).toBe(1)
    expect(u.starts).not.toContain(100)
  })
})

describe('the limit of the longest oligo and the stretch that the tiles may lie over', () => {
  const tight = { ...DEFAULT_RULES, allowRuleMisses: true, maxPrimerLen: 40, maxTiles: 6 }

  it('refuses a tile that is one base longer than the limit: a region of 101 bp needs a tile of 41 nt at a limit of 40 nt, and the blocker says by how much', () => {
    const r = designTiles({ ...setupOf(101, 3, { fAnn: 20, rAnn: 20 }), rules: tight })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.blocker).toContain('is at least 41 nt, 1 nt over the limit of 40 nt')
  })

  it('keeps the first window out of the bases that the primer of the left neighbour carries: with 30 bases cleared and a forward primer that pairs over 40 nt no window fits inside the primer behind them', () => {
    const s = setupOf(300, 2, { fAnn: 40, rAnn: 40 })
    const rules = { ...DEFAULT_RULES, allowRuleMisses: true }
    expect(designTiles({ ...s, rules, clear: { from: 5, to: 300 } }).ok).toBe(true)
    expect(designTiles({ ...s, rules, clear: { from: 30, to: 300 } }).ok).toBe(false)
  })

  it('keeps the last window out of the bases that the primer of the right neighbour carries: with 30 bases cleared and a reverse primer that pairs over 40 nt no window fits inside the primer before them', () => {
    const s = setupOf(300, 2, { fAnn: 40, rAnn: 40 })
    const rules = { ...DEFAULT_RULES, allowRuleMisses: true }
    expect(designTiles({ ...s, rules, clear: { from: 0, to: 295 } }).ok).toBe(true)
    expect(designTiles({ ...s, rules, clear: { from: 0, to: 270 } }).ok).toBe(false)
  })

  it('lays every tile within the stretch that is left: the first starts behind the cleared bases and the last ends before the cleared bases at the end', () => {
    const s = setupOf(300, 2, { fAnn: 40, rAnn: 40 })
    const r = designTiles({ ...s, rules: { ...DEFAULT_RULES, allowRuleMisses: true }, clear: { from: 10, to: 280 } })
    if (!r.ok) throw new Error(r.blocker)
    expect(r.design.tiles[0].start).toBeGreaterThanOrEqual(10 - s.forward.pairing.start)
    expect(r.design.tiles[r.design.tiles.length - 1].end).toBeLessThanOrEqual(280 - s.forward.pairing.start)
  })
})

describe('the preference for oligos under 100 nt', () => {
  it('takes more tiles within 100 nt before fewer tiles that go over it: 380 bp take six tiles of at most 100 nt, and four tiles of 109 nt where the preference is lifted (the setting preferredOligoLen)', () => {
    const s = setupOf(380, 1)
    const soft = { ...DEFAULT_RULES, allowRuleMisses: true }
    const six = designTiles({ ...s, rules: soft })
    const four = designTiles({ ...s, rules: { ...soft, preferredOligoLen: 120 } })
    if (!six.ok || !four.ok) throw new Error('no tiling')
    expect(six.design.tiles.length).toBe(6)
    expect(six.design.longest).toBeLessThanOrEqual(100)
    expect(four.design.tiles.length).toBe(4)
    expect(four.design.longest).toBeGreaterThan(100)
  })
})
