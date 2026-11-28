// The parts of the cloning module that lean on what the app already has: the source construct as the PCR template, existing oligos from
// the oligo tables, oligos handed back to them, the primers on the product, the PCR products a primer pair really makes. Each is
// tested at the seam where it meets the existing code, so a change on either side breaks here and not in the window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revComp } from '../../util/dna'
import { findBindingSites } from '../pcr/inSilicoPcr'
import { isAppMadeList, type StoredOligoTable } from '../../io/oligoTableStore'
import { intendedProduct, pcrProducts, siteCount } from './pcrSim'
import { chooseAnnealing, fixedAnnealing, forwardAnnealing, plainTpl, tplSlice, type Tpl } from './primerDesign'
import { DEFAULT_RULES, isFailure, type CloningPart } from './cloningTypes'
import { planTypeIIS } from './typeIISPlan'
import { planTemplates } from './planTemplates'
import { findExistingOligos } from './existingOligos'
import { productOfPlan } from './cloningProduct'
import { addAssemblyPart, getAssemblyParts, resetAssemblyPartsCache, sourceKey } from './assemblyParts'
import { ALL_SITES, SITES, plant, randomDna, part } from './cloningTestSequences'
import { memoryStorage } from '../../enzymes/localStorageMock'

describe('the shared PCR engine', () => {
  it('siteCount agrees with the binding sites the PCR check lists, and stops counting at its limit', () => {
    let seed = 1
    for (let i = 0; i < 300; i++) {
      const template = randomDna(60 + ((i * 37) % 340), seed++, [], 0.5)
      const circular = i % 2 === 0
      const from = (i * 13) % Math.max(1, template.length - 30)
      const raw = template.slice(from, from + 14 + (i % 17))
      const primer = i % 3 === 0 ? revComp(raw) : i % 3 === 1 ? raw : randomDna(20, seed++, [], 0.5)
      const k = 8 + (i % 7)
      const all = findBindingSites(template, circular, { name: 'p', sequence: primer }, k).length
      expect(siteCount(template, circular, primer, k), `case ${i}`).toBe(all)
      expect(siteCount(template, circular, primer, k, 2), `case ${i}, limit 2`).toBe(Math.min(all, 2))
    }
  })

  it('names the designed product when a partial site gives a second one', () => {
    const body = randomDna(300, 3, ALL_SITES)
    const forward = 'GGATC' + body.slice(0, 26)
    const reverse = 'CCTAG' + revComp(body.slice(-26))
    // a second, partial forward site UPSTREAM of the part: the 3' 14 nt of the forward primer, with another base in front of them
    const partial = (body[11] === 'T' ? 'A' : 'T') + body.slice(12, 26)
    const template = randomDna(80, 5, ALL_SITES) + partial + randomDna(60, 6, ALL_SITES) + body
    const products = pcrProducts(template, false, forward, reverse, 12)
    expect(products.length).toBeGreaterThan(1)
    const wanted = intendedProduct(products, template, false, body.slice(0, 26), revComp(body.slice(-26)))
    expect(wanted?.sequence).toBe(forward + body.slice(26, -26) + revComp(reverse))
  })
})

describe('a template that is not the part', () => {
  it('reads positions relative to the part, across the origin of a circular template', () => {
    const source = 'AAAACCCCGGGGTTTT'
    const t: Tpl = { seq: source, circular: true, offset: 14, length: 6 }
    expect(tplSlice(t, 0, 6)).toBe('TTAAAA')
    expect(tplSlice(t, -2, 4)).toBe('TTTT')
    expect(tplSlice({ ...t, circular: false }, 0, 6)).toBeNull()
    expect(tplSlice(plainTpl('ACGT'), 1, 2)).toBe('CG')
  })

  it('checks a primer against the whole source: a stretch repeated outside the part pushes the 3′ end past it', () => {
    const repeat = randomDna(40, 11, ALL_SITES, 0.55)
    const partSeq = repeat + randomDna(260, 12, ALL_SITES, 0.55)
    const source = randomDna(300, 13, ALL_SITES) + partSeq + randomDna(200, 14, ALL_SITES) + repeat + randomDna(300, 15, ALL_SITES)
    const tpl: Tpl = { seq: source, circular: true, offset: 300, length: partSeq.length }
    const alone = forwardAnnealing(partSeq, 0, 0, DEFAULT_RULES)
    const inSource = forwardAnnealing(tpl, 0, 0, DEFAULT_RULES)
    expect(alone.ok && inSource.ok).toBe(true)
    if (alone.ok && inSource.ok) {
      expect(alone.choice.annealing.length).toBeLessThan(40)
      expect(inSource.choice.annealing.length).toBeGreaterThan(40) // the 3' end has to leave the repeated 40-mer
    }
  })

  it('labels a primer instead of refusing it when only a shorter shared 3′ stretch is left', () => {
    const template = randomDna(4000, 21, [], 0.5)
    const read = (n: number) => (n <= 60 ? template.slice(0, n) : null)
    const rules = { ...DEFAULT_RULES, maxOffTargetRun: 3, relaxedOffTargetRun: 14 }
    const strict = chooseAnnealing(plainTpl(template), read, 0, { ...rules, relaxedOffTargetRun: 0 })
    const relaxed = chooseAnnealing(plainTpl(template), read, 0, rules)
    expect(strict.ok).toBe(false)
    expect(relaxed.ok && relaxed.choice.relaxedTo).toBe(14)
  })

  it('refuses a template that does not carry the part, an oligo with other letters than ACGT, and one id used twice', () => {
    const a = part('A', 400, 31)
    const b = part('B', 400, 32)
    expect(planTypeIIS([{ ...a, template: { sequence: b.sequence, circular: true, start: 0 } }, b])).toMatchObject({ failed: true, reason: expect.stringMatching(/does not carry the part/) })
    expect(planTypeIIS([{ ...a, fixedForward: 'ACGTNACGTACGT' }, b])).toMatchObject({ failed: true, reason: expect.stringMatching(/other than A, C, G and T/) })
    expect(planTypeIIS([a, { ...b, id: 'A' }])).toMatchObject({ failed: true, reason: expect.stringMatching(/same id/) })
  })
})

describe('an existing oligo as an outer primer', () => {
  const source = randomDna(300, 41, ALL_SITES) + randomDna(500, 42, ALL_SITES) + randomDna(300, 43, ALL_SITES)
  const start = 300
  const len = 500
  const p: CloningPart = { id: 'P', name: 'P', sequence: source.slice(start, start + len), template: { sequence: source, circular: true, start } }

  it('finds where an oligo anneals at the first and last base of a part, inside it or next to it', () => {
    // tails whose last base differs from the template next to the part, so the footprint ends exactly where the oligo's own part ends
    const before = source[start - 1] === 'A' ? 'C' : 'A'
    const after = source[start + len] === 'A' ? 'C' : 'A'
    const fwd = 'TTAA' + before + source.slice(start, start + 22)
    const rev = 'GGAT' + revComp(after) + revComp(source.slice(start + len - 22, start + len))
    const nextToFwd = source.slice(start - 25, start) // anneals just upstream of the part
    const a = fixedAnnealing(p.template ? { seq: source, circular: true, offset: start, length: len } : plainTpl(p.sequence), fwd, 'forward')
    const b = fixedAnnealing({ seq: source, circular: true, offset: start, length: len }, rev, 'reverse')
    const c = fixedAnnealing({ seq: source, circular: true, offset: start, length: len }, nextToFwd, 'forward')
    expect(a).toMatchObject({ tail: 'TTAA' + before, annealing: source.slice(start, start + 22) })
    expect(b?.tail).toBe('GGAT' + revComp(after))
    expect(b?.annealing).toBe(revComp(source.slice(start + len - 22, start + len)))
    expect(c?.tail).toBe('')
    expect(c?.annealing).toBe(nextToFwd)
    expect(fixedAnnealing({ seq: source, circular: true, offset: start, length: len }, randomDna(30, 44), 'forward')).toBeNull()
  })

  it('a part longer than half of its circular template is not folded onto its own start: the 200 bases it leaves out are shared, the first 100 behind the part and the last 100 in front of it', () => {
    // the part is bases 100 to 799 of a circle of 900; behind it lie bases 800 to 899, in front of it 0 to 99
    const circle = randomDna(900, 45, ALL_SITES)
    const tpl = { seq: circle, circular: true, offset: 100, length: 700 }
    const rev = 'CCATG' + revComp(circle.slice(100 + 700 - 24, 100 + 700))
    expect(fixedAnnealing(tpl, rev, 'reverse')?.annealing).toBe(revComp(circle.slice(100 + 700 - 24, 100 + 700)))
    // a reverse oligo that pairs wholly behind the part (830 to 853) is next to the part's last base, not one of its first
    const behindReverse = revComp(circle.slice(830, 854))
    expect(fixedAnnealing(tpl, behindReverse, 'reverse')).toMatchObject({ annealing: behindReverse, tail: '' })
    // a forward oligo that pairs wholly behind the part is no oligo of its first base, and one wholly in front of the part (60 to 83) is
    expect(fixedAnnealing(tpl, circle.slice(830, 854), 'forward')).toBeNull()
    expect(fixedAnnealing(tpl, circle.slice(60, 84), 'forward')).toMatchObject({ annealing: circle.slice(60, 84), tail: '' })
  })

  it('takes the oligos of the tables that anneal exactly once and leaves out one with a second site', () => {
    const decoyBody = source.slice(start + 100, start + 122)
    const oligos = [
      { name: 'oFwd', sequence: 'TTAAC' + source.slice(start, start + 22) },
      { name: 'oRev', sequence: 'GGATC' + revComp(source.slice(start + len - 22, start + len)) },
      { name: 'oElsewhere', sequence: source.slice(start + 200, start + 224) },
    ]
    const ends = findExistingOligos(p, oligos)
    expect(ends.forward?.name).toBe('oFwd')
    expect(ends.reverse?.name).toBe('oRev')
    // an oligo whose 3' end matches the part start AND a second place of the source is not offered
    const twice: CloningPart = { ...p, template: { sequence: source + decoyBody + source.slice(start, start + 22), circular: true, start } }
    expect(findExistingOligos(twice, oligos).forward?.name).toBe('oFwd') // still once on this source (the second copy is of the part start only after the decoy)
    const dup: CloningPart = { ...p, template: { sequence: source + source.slice(start - 5, start + 22), circular: true, start } }
    expect(findExistingOligos(dup, oligos).forward).toBeUndefined()
  })

  it('a two-step plan uses them as the outer primers of the first step, keeps their names and designs the second step on the real product', () => {
    const parts: CloningPart[] = [part('P1', 700, 51), part('P2', 800, 52), part('P3', 600, 53), part('P4', 900, 54)]
    parts[0].fixedForward = 'TTTAA' + parts[0].sequence.slice(0, 24)
    parts[0].fixedForwardName = 'oLeft1'
    parts[1].fixedReverse = 'CCAAT' + revComp(parts[1].sequence.slice(-24))
    parts[1].fixedReverseName = 'oRight1'
    // The circle is P1, P2, P3, P4; the list starts at P2, so that the first way the search cuts four parts is the arcs (P1 + P2) and (P3 + P4): the oligo of P1 stands at the start of the
    // first arc and the oligo of P2 at its end.
    const listed = [parts[1], parts[2], parts[3], parts[0]]
    const plan = planTypeIIS(listed, { stages: 'two-step', enzymes: ['BsaI', 'BsmBI', 'AarI'] })
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.amplicons.filter((a) => a.moleculeId.startsWith('arc')).map((a) => a.name).sort()).toEqual(['P1 + P2', 'P3 + P4'])
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    const existing = plan.primers.filter((q) => q.existing)
    expect(existing.map((q) => q.name).sort()).toEqual(['oLeft1', 'oRight1'])
    expect(existing.find((q) => q.name === 'oLeft1')?.tail).toBe('TTTAA')
    // the new oligos are still one numbered series
    const fresh = plan.primers.filter((q) => !q.existing).map((q) => q.name)
    expect(fresh).toEqual(fresh.map((_, i) => `Primer ${i + 1}`))
    // the arc template of the second step is the simulated product of the first, tail of the existing oligo included
    const arcProduct = plan.products.find((q) => q.outputId)
    expect(arcProduct?.sequence.startsWith('TTTAA' + parts[0].sequence.slice(0, 24))).toBe(true)
    expect(planTemplates(plan, listed).get(arcProduct?.outputId ?? '')?.seq).toBe(arcProduct?.sequence)
  })
})

describe('a chosen overhang', () => {
  it('is used where it can be, and refused by name where it cannot', () => {
    const parts = [part('A', 600, 61), part('B', 700, 62), part('C', 500, 63)]
    const free = planTypeIIS(parts, { stages: 'single', enzymes: ['BsaI'] })
    if (isFailure(free)) throw new Error(free.reason)
    const chosen = free.junctions[1].sequence
    const pinned = planTypeIIS(parts, { stages: 'single', enzymes: ['BsaI'], overhangs: { 1: chosen } })
    if (isFailure(pinned)) throw new Error(pinned.reason)
    expect(pinned.junctions[1].sequence).toBe(chosen)
    const impossible = planTypeIIS(parts, { stages: 'single', enzymes: ['BsaI'], overhangs: { 1: 'ACGA' } })
    expect(isFailure(impossible) && impossible.details.join(' ') + impossible.reason).toMatch(/chosen overhang ACGA/)
  })
})

describe('enzyme names the planner cannot use', () => {
  const parts = [part('A', 600, 71), part('B', 700, 72), part('C', 500, 73)]
  it('names a typed enzyme that is not in the library, and carries on with the others', () => {
    const only = planTypeIIS(parts, { enzymes: ['Foo123I'] })
    expect(isFailure(only) && only.details.join(' ')).toMatch(/Foo123I is not in the enzyme library/)
    const mixed = planTypeIIS(parts, { enzymes: ['Foo123I', 'BsaI', 'bsai'] })
    if (isFailure(mixed)) throw new Error(mixed.reason)
    expect(mixed.warnings.join(' ')).toMatch(/Foo123I is not in the enzyme library/)
    expect(mixed.junctions.every((j) => j.enzyme === 'BsaI')).toBe(true)
  })

  // (the ranking of two plans, clean first, is run in betterOfTwoPlansRanksCleanThenConstructThenProblemsThenOligoBases.test.ts; this is the same preference where the planners make the choice)
  it('plans with the enzyme that has no site in the construct, and with an enzyme that has one alone there is no plan, named by the sites', () => {
    // P2 holds one BsaI site: a plan that cuts with BsaI would cut the part at it
    const parts = [part('P1', 500, 81), { ...part('P2', 600, 82), sequence: plant(randomDna(600, 82, ALL_SITES), SITES.BsaI, 250) }, part('P3', 700, 83)]
    const both = planTypeIIS(parts, { stages: 'single', enzymes: ['BsaI', 'BsmBI'] })
    if (isFailure(both)) throw new Error(both.reason)
    expect(both.junctions.map((j) => j.enzyme)).toEqual(['BsmBI', 'BsmBI', 'BsmBI'])
    expect(both.verification.circleEqualsTarget).toBe(true)
    expect(both.verification.problems).toEqual([])
    const only = planTypeIIS(parts, { stages: 'single', enzymes: ['BsaI'] })
    expect(isFailure(only)).toBe(true)
    if (isFailure(only)) expect(only.details).toContain('BsaI: sites per part 0, 1, 0; in the construct 1')
  })
})

describe('the product', () => {
  it('carries the plan’s oligos as primers where their 3′ end anneals, forward and reverse', () => {
    const parts = [part('A', 600, 91), part('B', 700, 92), part('C', 500, 93)]
    const plan = planTypeIIS(parts, { stages: 'single', enzymes: ['BsaI'] })
    if (isFailure(plan)) throw new Error(plan.reason)
    const product = productOfPlan(plan, 'built', plan.primers.map((p) => ({ name: `built ${p.name}`, sequence: p.sequence })))
    const primers = product.features.filter((f) => f.type === 'PCR_primer')
    expect(primers.length).toBeGreaterThanOrEqual(plan.primers.length)
    const n = plan.target.length
    const circ = (start: number, end: number) => (end >= start ? plan.target.slice(start, end + 1) : plan.target.slice(start) + plan.target.slice(0, end + 1))
    for (const f of primers) {
      const oligo = plan.primers.find((p) => `built ${p.name}` === f.name)!.sequence
      const bases = circ(f.start, f.end)
      expect(f.strand === 1 ? oligo.endsWith(bases) : oligo.endsWith(revComp(bases))).toBe(true)
      expect(f.start).toBeGreaterThanOrEqual(0)
      expect(f.start).toBeLessThan(n)
    }
    expect(primers.some((f) => f.strand === 1) && primers.some((f) => f.strand === -1)).toBe(true)
  })
})

describe('the oligo tables', () => {
  const t = (name: string, oligos: { name: string; sequence: string }[], active?: boolean): StoredOligoTable => ({ name, parse: { oligos, skipped: 0 }, active })
  // INVERTED 20.11.2026 (review of everything Excel): the oligos of a module used to go into an entry of their own ("Custom cloning oligos"); they go into the user's file, and
  // such an entry is a leftover that is removed when the set is loaded
  it('takes a list with no file behind it that a module made for a leftover, and a file list (with a file name) for none', () => {
    expect(isAppMadeList(t('Custom cloning oligos', [{ name: 'x P1', sequence: 'GGGGCCCCAAAATTTT' }]))).toBe(true)
    expect(isAppMadeList(t('lab.xlsx', [{ name: 'o1', sequence: 'ACGTACGTACGTACGT' }]))).toBe(false)
    expect(isAppMadeList({ ...t('Oligos', []), folder: { key: 'Z:/lab/Oligos', tables: 1, skippedFiles: 0 } })).toBe(false)
    expect(isAppMadeList({ ...t('Custom cloning oligos', []), path: 'C:/x/Custom cloning oligos' })).toBe(false)
  })
})

describe('parts that remember their source', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the construct a part came from across a restart, and stores one source once however many parts it gave', () => {
    const source = randomDna(900, 101, ALL_SITES)
    addAssemblyPart({ name: 'a', sequence: source.slice(100, 300), source: 'x: 101-300', template: { sequence: source, circular: true, start: 100 } })
    addAssemblyPart({ name: 'b', sequence: source.slice(400, 700), source: 'x: 401-700', template: { sequence: source, circular: true, start: 400 } })
    addAssemblyPart({ name: 'c', sequence: 'ACGT'.repeat(10), source: 'pasted' })
    const stash = JSON.parse(store.get('seqeditor.assembly.sources.v1') ?? '{}')
    expect(Object.keys(stash)).toEqual([sourceKey(source)])
    resetAssemblyPartsCache()
    const back = getAssemblyParts()
    expect(back[0].template).toEqual({ sequence: source, circular: true, start: 100 })
    expect(back[1].template?.start).toBe(400)
    expect(back[2].template).toBeUndefined()
  })

  it('a part is its own template again when the stored source is gone', () => {
    const source = randomDna(300, 102, ALL_SITES)
    addAssemblyPart({ name: 'a', sequence: source.slice(10, 90), source: 'x', template: { sequence: source, circular: false, start: 10 } })
    store.delete('seqeditor.assembly.sources.v1')
    resetAssemblyPartsCache()
    expect(getAssemblyParts()[0].template).toBeUndefined()
    expect(getAssemblyParts()[0].sequence).toBe(source.slice(10, 90))
  })
})

describe('a typed site is the same site the plan names', () => {
  it('the BsaI recognition site of the library is the one the tails carry', () => {
    const plan = planTypeIIS([part('A', 500, 111), part('B', 500, 112)], { stages: 'single', enzymes: ['BsaI'] })
    if (isFailure(plan)) throw new Error(plan.reason)
    const tailed = plan.primers.filter((p) => p.tail.length > 0)
    expect(tailed.length).toBeGreaterThan(0)
    expect(tailed.every((p) => p.tail.includes(SITES.BsaI))).toBe(true)
  })
})
