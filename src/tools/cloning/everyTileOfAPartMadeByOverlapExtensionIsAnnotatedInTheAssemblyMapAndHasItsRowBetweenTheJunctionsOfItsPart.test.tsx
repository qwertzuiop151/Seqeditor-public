// A part made by overlap extension (30.11.2026): every oligo of its plan is annotated in the assembly map, and the part has a row of its own in the junction area of the window, as every pair of overlapping primers
// has one.
// The expectations come from the bases of the plan, never from the code under test: a tile is where its bases (or their reverse complement) are in the product, tiles pair in twos over exactly the overlap the rules
// name, and the map's sequence holds each annotated oligo at its place. 40 random parts of 61 to 500 bases in two methods, the neighbours of 600 bases.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { describe, expect, it, vi } from 'vitest'
import { revComp } from '../../util/dna'
import { assemblyMapOfPlan } from './assemblyMap'
import { productOfPlan } from './cloningProduct'
import { oligosOfPlan } from './oligoListActions'
import { bindingLengths } from './cloningViewModel'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import JunctionLines from './JunctionLines'
import { CLONING_CHAR_WIDTH, primerAtRange } from './junctionLine'
import { overlapExtensionLine } from './overlapExtensionLine'
import { tileLayoutOf } from './overlapExtensionLayout'
import { planCloning, type PlanOptions } from './planCloning'
import { planTemplates } from './planTemplates'
import { overlapExtensionTestPlans } from './overlapExtensionTestPlans'

const views = vi.hoisted(() => new Map<string, Record<string, unknown>>())
vi.mock('../../enzymes/EmbeddedSequenceView', () => ({
  default: (props: { viewName: string }) => {
    views.set(props.viewName, props as unknown as Record<string, unknown>)
    return null
  },
}))

const plans = overlapExtensionTestPlans

describe('the plans of the parts made by overlap extension, as set up here', () => {
  it('are plans, in most cases: the set-up of the tests below is not empty', () => {
    expect(plans.length).toBeGreaterThanOrEqual(30)
    expect(plans.every((p) => p.plan.made?.some((m) => m.mode === 'overlap'))).toBe(true)
  })
})

// Every map that arises from a plan carries every oligo of it (30.11.2026): the tiles were annotated in the product (which finds every oligo of the plan on the finished
// construct by its 3' end) but not in the assembly map. A map that the window makes of a plan annotates EVERY oligo of the plan, whatever way a part is made by: this is asked of both maps, for a part made by overlap
// extension, by annealed oligos and by PCR alone. An annotated oligo is the stretch of the map its bases (or their reverse complement) are, the 3' end of it where the map holds only that (the finished construct).
describe('every map that arises from a plan annotates every oligo of the plan', () => {
  const plain: { plan: CloningPlan; input: CloningPart[]; label: string }[] = []
  for (let seed = 1; seed <= 8; seed++) {
    for (const [way, length] of [['annealed', 60 + seed * 8], [undefined, 700]] as const) {
      const input: CloningPart[] = [
        { id: 'a', name: 'Backbone', sequence: randomDna(600, 8000 + seed, ALL_SITES) },
        { id: 'x', name: 'Linker', sequence: randomDna(length, 9000 + seed, ALL_SITES), ...(way ? { madeBy: way } : {}) },
        { id: 'c', name: 'Cassette', sequence: randomDna(600, 9500 + seed, ALL_SITES) },
      ]
      const plan = planCloning(input, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
      if (!isFailure(plan)) plain.push({ plan, input, label: `${way ?? 'PCR'} ${length} bp, seed ${seed}` })
    }
  }
  // the other ways to plan a list (two steps, one pot, Gibson in two steps, the hybrid of both): their maps hold the same oligos (measured 30.11.2026 on 165 plans of all eight ways: the assembly map of Tour 10
  // missed 464 tiles of parts made by overlap extension and nothing else; the product missed none)
  const more: typeof plain = []
  const ways: [string, PlanOptions][] = [
    ['typeIIS two-step', { chemistry: 'typeIIS', typeIIS: { stages: 'two-step' } }],
    ['typeIIS one-pot', { chemistry: 'typeIIS', typeIIS: { stages: 'one-pot' } }],
    ['gibson two-step', { chemistry: 'gibson', gibson: { stages: 'two-step' } }],
    ['hybrid', { chemistry: 'hybrid' }],
  ]
  for (let seed = 1; seed <= 3; seed++) {
    for (const [method, options] of ways) {
      for (const [way, length] of [['overlap', 220], ['annealed', 70]] as const) {
        const input: CloningPart[] = [
          { id: 'a', name: 'Backbone', sequence: randomDna(600, 5000 + seed, ALL_SITES) },
          { id: 'x', name: 'Linker', sequence: randomDna(length, 5500 + seed, ALL_SITES), madeBy: way },
          { id: 'c', name: 'Cassette', sequence: randomDna(600, 5900 + seed, ALL_SITES) },
        ]
        const plan = planCloning(input, options)
        if (!isFailure(plan)) more.push({ plan, input, label: `${way} ${length} bp, ${method}, seed ${seed}` })
      }
    }
  }
  const stretch = (doc: { sequence: string }, f: { start: number; end: number; strand: 1 | -1 }): string => {
    const top = f.end >= f.start ? doc.sequence.slice(f.start, f.end + 1) : doc.sequence.slice(f.start) + doc.sequence.slice(0, f.end + 1)
    return f.strand === 1 ? top : revComp(top)
  }

  it('the product and the assembly map, for parts made by overlap extension, by annealed oligos and by PCR alone', () => {
    const cases = [...plans.map((p) => ({ plan: p.plan, input: p.input, label: `overlap extension ${p.chemistry} ${p.len} bp` })), ...plain, ...more]
    expect(cases.length).toBeGreaterThanOrEqual(40)
    expect(more.length, 'the plans of the other ways to plan a list are among the cases').toBeGreaterThanOrEqual(8)
    expect(more.some((m) => m.plan.chemistry === 'hybrid') && more.some((m) => m.plan.stages.length > 1), 'a plan of two steps and a hybrid plan are among them').toBe(true)
    for (const { plan, input, label } of cases) {
      const maps = [
        ['the product', productOfPlan(plan, 'product', oligosOfPlan(plan, 'plan'), input)],
        ['the assembly map', assemblyMapOfPlan(plan, 'map', input)],
      ] as const
      for (const [which, doc] of maps) {
        const bars = doc.features.filter((f) => f.type === 'PCR_primer')
        for (const oligo of plan.primers) {
          const bases = oligo.sequence.toUpperCase()
          const found = bars.some((f) => {
            const read = stretch(doc, f)
            return read.length >= 18 && bases.endsWith(read)
          })
          expect(found, `${label}: ${oligo.name} (${oligo.madeFor ?? 'primer'}) is annotated in ${which}`).toBe(true)
        }
      }
    }
  })
})

describe('the tiles of the part on the product of its PCR', () => {
  it('lie where their bases are: a top-strand tile reads like the product, a bottom-strand tile like its reverse complement; they stand in order and alternate; two neighbours pair over the overlap of the rules', () => {
    for (const { plan, len, chemistry } of plans) {
      const a = plan.amplicons.find((x) => x.name === 'Insert')!
      const layout = tileLayoutOf(plan, a)!
      const label = `${chemistry}, ${len} bp`
      expect(layout, label).not.toBeNull()
      const product = a.sequence.toUpperCase()
      expect(layout.tiles.length % 2, `${label}: an even number of tiles`).toBe(0)
      expect(layout.tiles.length, label).toBeGreaterThanOrEqual(2)
      layout.tiles.forEach((t, k) => {
        const bases = t.oligo.sequence.toUpperCase()
        const there = product.slice(t.start, t.end + 1)
        expect(there, `${label}: tile ${k + 1} lies over its own bases`).toBe(t.strand === 1 ? bases : revComp(bases))
        expect(t.oligo.direction, label).toBe(t.strand === 1 ? 'forward' : 'reverse')
        if (k > 0) {
          expect(t.start, `${label}: tiles stand in order`).toBeGreaterThan(layout.tiles[k - 1].start)
          expect(t.strand, `${label}: tiles alternate`).toBe(-layout.tiles[k - 1].strand)
        }
      })
      // the chain is the outer forward primer, the tiles and the outer reverse primer: every two neighbours pair over an overlap, k + 1 of them for k tiles (his answer of 30.11.2026: five bars for four tiles)
      expect(layout.overlaps.length, label).toBe(layout.tiles.length + 1)
      for (const x of layout.overlaps) {
        const length = x.end - x.start + 1
        const outer = x.first === 0 || x.second === layout.tiles.length + 1
        // two tiles pair over exactly the overlap of the rules; an end tile with an outer primer over at least that (the primer pairs with all of its footprint that the tile covers)
        if (outer) expect(length, `${label}: the overlap of ${x.first} and ${x.second} with an outer primer`).toBeGreaterThanOrEqual(DEFAULT_RULES.tileOverlap)
        else expect(length, `${label}: the overlap of tile ${x.first} and ${x.second}`).toBe(DEFAULT_RULES.tileOverlap)
      }
    }
  })

  it('are not drawn for a PCR that is no part made by overlap extension, nor where a tile is not on the product', () => {
    const { plan } = plans[0]
    expect(tileLayoutOf(plan, plan.amplicons.find((x) => x.name === 'Backbone')!)).toBeNull()
    const a = plan.amplicons.find((x) => x.name === 'Insert')!
    expect(tileLayoutOf(plan, { ...a, sequence: a.sequence.toUpperCase().replace(/A/g, 'C') })).toBeNull()
  })
})

describe('the assembly map', () => {
  it('annotates every oligo of the plan, the tiles of a part made by overlap extension included, each over the bases it is made of, and every overlap of its chain', () => {
    for (const { plan, len, chemistry } of plans) {
      const map = assemblyMapOfPlan(plan, 'map', [])
      const label = `${chemistry}, ${len} bp`
      const bars = map.features.filter((f) => f.type === 'PCR_primer')
      expect(bars.length, `${label}: one bar for each oligo of the plan`).toBe(plan.primers.length)
      for (const oligo of plan.primers) {
        const bases = oligo.sequence.toUpperCase()
        const hit = bars.find((f) => f.name === oligo.name && map.sequence.slice(f.start, f.end + 1) === (f.strand === 1 ? bases : revComp(bases)))
        expect(hit, `${label}: ${oligo.name} (${oligo.madeFor ?? 'primer'}) is annotated over its own bases`).toBeTruthy()
      }
      const tiles = plan.primers.filter((p) => p.madeFor === 'overlap')
      expect(tiles.length, label).toBeGreaterThanOrEqual(2)
      expect(map.features.filter((f) => f.type === 'misc_feature' && /^\d+ nt overlap$/.test(f.name)).length, `${label}: the overlaps of the chain, the outer primers with their end tiles included`).toBe(tiles.length + 1)
    }
  })
})

describe('the row of the part in the junction area', () => {
  it('has the product of the part as its sequence, the outer primers and the tiles as bars on their strands with the colour and the arrow of an oligo, and the oligo each bar was drawn from', () => {
    for (const { plan, input, len, chemistry } of plans.slice(0, 12)) {
      const made = plan.made!.find((m) => m.mode === 'overlap')!
      const line = overlapExtensionLine(plan, made, input)!
      const label = `${chemistry}, ${len} bp`
      expect(line, label).toBeTruthy()
      expect(line.sequence, label).toBe(plan.amplicons.find((x) => x.name === 'Insert')!.sequence.toUpperCase())
      const bars = Object.values(line.features).filter((f) => f.type === 'PCR_primer')
      expect(bars.length, `${label}: two outer primers and the tiles`).toBe(2 + made.oligos.length)
      expect(new Set(Object.keys(line.features)).size, `${label}: the bars have ids of their own`).toBe(Object.keys(line.features).length)
      for (const bar of bars) {
        expect(bar.arrowheadType, label).toBe(bar.strand === 1 ? 'TOP' : 'BOTTOM')
        const oligo = line.oligoOfBar[bar.id]
        expect(oligo, `${label}: ${bar.name} has its oligo`).toBeTruthy()
        const bases = oligo.sequence.toUpperCase()
        expect(line.sequence.slice(bar.start, bar.end + 1), `${label}: ${bar.name} lies over its own bases`).toBe(bar.strand === 1 ? bases : revComp(bases))
        // a clicked bar is copied whole, as an oligo is ordered
        expect(primerAtRange(line, { start: bar.start, end: bar.end })?.sequence.toUpperCase(), label).toBe(bases)
      }
    }
  })

  it('is not made for an annealed duplex, nor for a part the plan holds no product of', () => {
    const { plan } = plans[0]
    const made = plan.made!.find((m) => m.mode === 'overlap')!
    expect(overlapExtensionLine(plan, { ...made, mode: 'annealed' })).toBeNull()
    expect(overlapExtensionLine(plan, { ...made, id: 'nobody' })).toBeNull()
  })

  it('stands between the two junctions of its part, in the order of the ring, and is asked of the view as a whole product (as tall as its rows, no gap blank, no strong cut)', async () => {
    const { plan, input } = plans.find((p) => p.chemistry === 'typeIIS')!
    views.clear()
    const m = await mount(<JunctionLines plan={plan} binding={bindingLengths(plan, planTemplates(plan, input))} listNames={new Map()} onRenamePrimer={() => undefined} parts={input} />)
    await settled(async () => {
      for (let i = 0; i < 10 && views.size < plan.junctions.length + 1; i++) await new Promise((r) => setTimeout(r, 0))
    })
    const order = [...views.keys()]
    await m.unmount()
    // the junction at the top of the ring (in front of the first part, the one that closes the ring) comes first (03.12.2026), then along the ring: the part is the second of the three, so the junction into it, the part, the junction out of it
    expect(order).toEqual(['cc-junction-2', 'cc-junction-0', 'cc-overlap-extension-x', 'cc-junction-1'])
    const row = views.get('cc-overlap-extension-x')!
    expect(row.fitUncapped).toBe(true)
    expect(row.blankN).toBe(false)
    expect(row.strongCuts).toBe(false)
    expect(row.enzymeNames).toEqual([])
    expect(row.charWidth).toBe(CLONING_CHAR_WIDTH)
    expect(row.releaseOnUnmount).toBe(true)
    expect(typeof row.copyOverride).toBe('function')
    expect(typeof row.renameFeature).toBe('function')
    expect(views.get('cc-junction-0')!.fitUncapped).toBe(false)
  })

  it('is the only extra row: a plan with no part made by overlap extension has the rows of its junctions and no other', async () => {
    const input: CloningPart[] = [
      { id: 'a', name: 'A', sequence: randomDna(700, 71, ALL_SITES) },
      { id: 'b', name: 'B', sequence: randomDna(600, 72, ALL_SITES) },
      { id: 'c', name: 'C', sequence: randomDna(500, 73, ALL_SITES) },
    ]
    const plan = planCloning(input, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    views.clear()
    const m = await mount(<JunctionLines plan={plan} binding={bindingLengths(plan, planTemplates(plan, input))} listNames={new Map()} onRenamePrimer={() => undefined} parts={input} />)
    await settled(async () => {
      for (let i = 0; i < 10 && views.size < plan.junctions.length; i++) await new Promise((r) => setTimeout(r, 0))
    })
    const order = [...views.keys()]
    await m.unmount()
    expect(order).toEqual(['cc-junction-2', 'cc-junction-0', 'cc-junction-1'])
  })
})
