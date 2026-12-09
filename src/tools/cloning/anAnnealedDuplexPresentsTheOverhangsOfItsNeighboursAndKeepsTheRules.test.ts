// A part made from annealed oligos is a duplex of two synthetic oligos, no PCR: top = left overhang + core, bottom = reverse complement of (core + right overhang), so that each end presents a 5' overhang
// and the double-stranded part is the core. The overhangs are the windows the planner chose at the two junctions of the part (the neighbours' primers carry the same bases); each oligo is at most 120
// nt, the core at most 110 nt and at least 20 nt, the last five nt of each oligo carry 3 G/C, no recognition site lies in the oligos or across their ends, and the part is Type IIS only. The expectations are
// written here from the sequences, the expression of the geometry included (it is not read back from the designer).
import { describe, expect, it } from 'vitest'
import { duplexOf, duplexProblems, contextOf } from './annealedDuplex'
import { designTube } from './typeIISDesign'
import { enzymeGeometry } from './enzymeGeometry'
import { planCloning } from './planCloning'
import { carriedVariants, tooShortToAmplify, unprimableButCarriable, unprimableButSplittable } from './carryParts'
import { productOfPlan } from './cloningProduct'
import { templateLabel } from './cloningViewModel'
import { duplexPiece, joinInOrder } from './typeIISSim'
import { part, randomDna, rc, ALL_SITES } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningPlan, type CloningRules } from './cloningTypes'

const gc = (s: string) => [...s].filter((c) => c === 'G' || c === 'C').length
const duplexPart = (len: number, seed: number, name = 'Duplex'): CloningPart => ({ ...part(name, len, seed), madeBy: 'annealed' })
const planOf = (parts: CloningPart[], over: { rules?: Partial<CloningRules>; stages?: 'auto' | 'single' | 'two-step' | 'one-pot'; chemistry?: 'typeIIS' | 'gibson' | 'hybrid' } = {}): CloningPlan | { failed: true; reason: string; details: string[] } => {
  const stages = over.stages ?? 'single'
  return planCloning(parts, { chemistry: over.chemistry ?? 'typeIIS', typeIIS: { stages, rules: over.rules }, gibson: { stages: stages === 'one-pot' ? 'auto' : stages }, hybrid: {} })
}
const must = (p: ReturnType<typeof planOf>): CloningPlan => {
  if (isFailure(p as never)) throw new Error(`no plan: ${(p as { reason: string }).reason} | ${(p as { details: string[] }).details.slice(0, 5).join(' | ')}`)
  return p as CloningPlan
}
const around = (len: number, seed: number): CloningPart[] => [part('A', 600, 1), duplexPart(len, seed), part('B', 600, 3), part('C', 600, 4)]

describe.each([[60, 5], [80, 5], [90, 7], [110, 9]] as const)('a duplex of %i bp (seed %i) in a Type IIS plan', (len, seed) => {
  const parts = around(len, seed)
  const plan = must(planOf(parts))
  const made = plan.made!.find((m) => m.id === 'Duplex')!
  const [top, bottom] = made.oligos.map((i) => plan.primers[i])
  const ohl = plan.junctions.find((j) => j.rightPart === 'Duplex')!.sequence
  const ohr = plan.junctions.find((j) => j.leftPart === 'Duplex')!.sequence

  it('is a clean plan: the simulated ligation of the pieces, the duplex made from its two oligos among them, gives the construct', () => {
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(made.mode).toBe('annealed')
    expect(made.oligos).toHaveLength(2)
  })

  it('is no PCR: it has an entry among the products that says so, and the PCR table lists the three PCRs of the others', () => {
    const entry = plan.amplicons.find((a) => a.moleculeId === 'Duplex')!
    expect(entry.made).toBe('annealed')
    expect(entry.primers).toEqual([top.name, bottom.name])
    expect(plan.amplicons.filter((a) => !a.made).map((a) => a.moleculeId)).toEqual(['A', 'B', 'C'])
    expect(templateLabel(plan, [], entry)).toBe('annealed oligos')
    expect(plan.stages.flatMap((s) => s.reactions).map((r) => `${r.name}: ${r.text}`)).toContain(`Duplex: annealed oligos: anneal ${top.name} + ${bottom.name} (no PCR)`)
  })

  it('has the geometry top = left overhang + core and bottom = reverse complement of (core + right overhang), the overhangs those the neighbours need', () => {
    expect(top.direction).toBe('forward')
    expect(bottom.direction).toBe('reverse')
    expect(top.sequence.startsWith(ohl)).toBe(true)
    const core = top.sequence.slice(ohl.length)
    expect(bottom.sequence).toBe(rc(core + ohr))
    // each end presents a 5' single-stranded overhang, and the double-stranded part is the core
    expect(top.presents).toBe(ohl.length)
    expect(bottom.presents).toBe(ohr.length)
    expect(rc(bottom.sequence.slice(ohr.length))).toBe(core)
    expect(top.sequence.length).toBe(ohl.length + core.length)
    expect(bottom.sequence.length).toBe(core.length + ohr.length)
    // and the oligos are the construct: the top strand reads it, the bottom strand reads its reverse complement
    const ring = plan.target + plan.target
    expect(ring.includes(top.sequence + ohr)).toBe(true)
    // the overhangs are the windows of the two junctions of the part: the neighbours' primers carry the same bases (the reverse primer of the part before it the complement of the left one, the forward
    // primer of the part behind it the right one)
    const before = plan.primers.find((o) => o.direction === 'reverse' && o.purpose.startsWith('A,'))!
    const behind = plan.primers.find((o) => o.direction === 'forward' && o.purpose.startsWith('B,'))!
    expect(before.sequence.includes(rc(ohl))).toBe(true)
    expect(behind.sequence.includes(ohr)).toBe(true)
  })

  it('keeps the rules: each oligo at most 120 nt, the core between 20 and 110 nt, 3 G/C in the last five nt of each oligo, no Tm', () => {
    const core = top.sequence.length - ohl.length
    expect(core).toBeGreaterThanOrEqual(20)
    expect(core).toBeLessThanOrEqual(110)
    for (const o of [top, bottom]) {
      expect(o.sequence.length).toBeLessThanOrEqual(120)
      expect(gc(o.sequence.slice(-5)), `${o.name}`).toBeGreaterThanOrEqual(3)
      expect(o.tm).toBeNull()
      expect(o.madeFor).toBe('annealed')
    }
  })

  it('has no recognition site of the enzyme in either oligo or across their ends', () => {
    const geo = enzymeGeometry(plan.enzymes[0].enzyme)!
    for (const o of [top, bottom]) for (const s of [geo.site, rc(geo.site)]) expect(o.sequence.includes(s), `${o.name} holds ${s}`).toBe(false)
    const ring = plan.target + plan.target
    const at = ring.indexOf(top.sequence)
    const stretch = ring.slice(at - (geo.site.length - 1), at + top.sequence.length + ohr.length + (geo.site.length - 1))
    for (const s of [geo.site, rc(geo.site)]) expect(stretch.includes(s)).toBe(false)
  })

  it('gives the product the part whole, with the annotation of its source', () => {
    const product = productOfPlan(plan, 'product', [], [{ id: 'Duplex', annotations: [{ name: 'inside', type: 'misc_feature', start: 10, end: 40, strand: 1, qualifiers: {} }] }])
    const start = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.id === 'Duplex')!.start
    const f = product.features.find((x) => x.name === 'inside')!
    expect(f.start).toBe(start + 10)
    expect(product.sequence.slice(f.start, f.end + 1)).toBe(parts[1].sequence.slice(10, 41))
  })
})

describe('where a duplex does not apply, the plan says so with the reason', () => {
  it('is not planned with Gibson or Type IIS + Gibson: a Gibson join has no sticky ends', () => {
    for (const chemistry of ['gibson', 'hybrid'] as const) {
      const p = planOf(around(80, 5), { chemistry })
      expect(isFailure(p as never)).toBe(true)
      expect((p as { reason: string }).reason).toMatch(/^Duplex cannot be made from annealed oligos: only the Type IIS method plans it: the duplex presents the sticky ends that a Type IIS digest of its neighbours leaves, and a Gibson join has no sticky ends$/)
    }
  })

  it('is refused for a part longer than two oligos of 120 nt make, with the numbers', () => {
    const p = planOf(around(130, 5))
    expect((p as { reason: string }).reason).toBe('Duplex cannot be made from annealed oligos: a part of 130 bp is longer than the 126 bp that two oligos of at most 120 nt make (the double-stranded core is at most 110 bp)')
  })

  it('is refused for a part shorter than the stretch that its two oligos pair', () => {
    const p = planOf(around(19, 5))
    expect((p as { reason: string }).reason).toMatch(/a part of 19 bp is shorter than the 20 nt that the two oligos of a duplex pair/)
  })

  it('names the limit of the core where the windows cannot keep it: a core limit of 60 nt for a molecule of 80 bp, with the numbers of the first windows', () => {
    const geo = enzymeGeometry('BsaI')!
    const bases = [randomDna(300, 1, ALL_SITES), randomDna(80, 2, ALL_SITES), randomDna(300, 3, ALL_SITES)]
    let at = 0
    const molecules = bases.map((b, i) => {
      const m = { id: `m${i}`, name: `m${i}`, start: at, length: b.length }
      at += b.length
      return m
    })
    const res = designTube({ target: bases.join(''), molecules, templates: bases, closed: true, geo, rules: { ...DEFAULT_RULES, maxDuplexCore: 60 }, made: [undefined, 'annealed', undefined] })
    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.reason).toBe('the annealed oligos of m1 cannot keep the rules between any two overhang windows of their junctions')
    expect(res.details.join(' | ')).toMatch(/m1: the core of \d+ nt is \d+ nt over the limit of 60 nt/)
  })

  it('keeps the part whole where the core limit is wide enough, and the plan is made: the same molecule with the limit at its default', () => {
    const geo = enzymeGeometry('BsaI')!
    const bases = [randomDna(300, 1, ALL_SITES), randomDna(80, 2, ALL_SITES), randomDna(300, 3, ALL_SITES)]
    let at = 0
    const molecules = bases.map((b, i) => {
      const m = { id: `m${i}`, name: `m${i}`, start: at, length: b.length }
      at += b.length
      return m
    })
    const res = designTube({ target: bases.join(''), molecules, templates: bases, closed: true, geo, rules: DEFAULT_RULES, made: [undefined, 'annealed', undefined] })
    expect(res.ok).toBe(true)
  })

  it('needs a neighbour on both sides in its reaction: at the end of a chain it is refused', () => {
    const geo = enzymeGeometry('BsaI')!
    const bases = [randomDna(300, 1, ALL_SITES), randomDna(80, 2, ALL_SITES), randomDna(300, 3, ALL_SITES)]
    let at = 0
    const molecules = bases.map((b, i) => {
      const m = { id: `m${i}`, name: `m${i}`, start: at, length: b.length }
      at += b.length
      return m
    })
    const res = designTube({ target: bases.join(''), molecules, templates: bases, closed: false, geo, rules: DEFAULT_RULES, made: ['annealed', undefined, undefined] })
    expect(res.ok).toBe(false)
    expect(res.ok ? '' : res.reason).toMatch(/needs a neighbour on both sides in its reaction/)
  })
})

describe('the rules of a duplex are read on its oligos, with the numbers', () => {
  const target = randomDna(400, 3, ALL_SITES)
  const m = { id: 'm', name: 'm', start: 100, length: 100 }
  const left = { start: 96, seq: target.slice(96, 100) }
  const right = { start: 198, seq: target.slice(198, 202) }
  const d = duplexOf(target, m, left, right)!

  it('holds the geometry: the top oligo from the left window to the right window, the bottom oligo the reverse complement of core and right overhang', () => {
    expect(d.top).toBe(target.slice(96, 198))
    expect(d.leftOverhang).toBe(target.slice(96, 100))
    expect(d.core).toBe(target.slice(100, 198))
    expect(d.rightOverhang).toBe(target.slice(198, 202))
    expect(d.bottom).toBe(rc(target.slice(100, 202)))
  })

  it('says how far a core is over the limit and how far an oligo is over 120 nt', () => {
    const long = duplexOf(target, { ...m, length: 130 }, left, { start: 228, seq: target.slice(228, 232) })!
    const problems = duplexProblems(long, contextOf(target, left, long, 5), ['GGTCTC'], DEFAULT_RULES)
    expect(problems.hard.join(' | ')).toMatch(/the core of 128 nt is 18 nt over the limit of 110 nt/)
    expect(problems.hard.join(' | ')).toMatch(/the top oligo of 132 nt is 12 nt over the limit of 120 nt/)
    expect(problems.hard.join(' | ')).toMatch(/the bottom oligo of 132 nt is 12 nt over the limit of 120 nt/)
  })

  it('says that a core is shorter than the stretch that two oligos pair', () => {
    const short = duplexOf(target, { ...m, length: 18 }, left, { start: 118, seq: target.slice(118, 122) })!
    expect(duplexProblems(short, contextOf(target, left, short, 5), [], DEFAULT_RULES).hard.join(' | ')).toMatch(/the core of 18 nt is shorter than the 20 nt that the two oligos pair/)
  })

  it('names the clamp of a 3\' end that carries fewer than 3 G/C in its last five nt', () => {
    const ring = 'ACGT' + 'GCAGTCCAGTCAGTAGCTA' + 'AAAAA' + randomDna(100, 4, ALL_SITES)
    const dd = duplexOf(ring, { id: 'w', name: 'w', start: 4, length: 24 }, { start: 0, seq: ring.slice(0, 4) }, { start: 28, seq: ring.slice(28, 32) })!
    expect(dd.top.slice(-5)).toBe('AAAAA')
    expect(duplexProblems(dd, contextOf(ring, { start: 0, seq: ring.slice(0, 4) }, dd, 5), [], DEFAULT_RULES).clamp.join(' | ')).toMatch(/the last five nt of the top oligo carry 0 G\/C \(minimum 3\)/)
  })

  it('finds a recognition site in the oligos and across their ends, on either strand', () => {
    const planted = target.slice(0, 120) + 'GGTCTC' + target.slice(126)
    const dd = duplexOf(planted, m, left, right)!
    expect(duplexProblems(dd, contextOf(planted, left, dd, 5), ['GGTCTC'], DEFAULT_RULES).hard.join(' | ')).toMatch(/a recognition site \(GGTCTC\) lies in the oligos or across their ends/)
    // a site that begins in the left neighbour and ends in the top oligo
    const across = target.slice(0, 94) + 'GGTCTC' + target.slice(100)
    const da = duplexOf(across, m, { start: 96, seq: across.slice(96, 100) }, right)!
    expect(duplexProblems(da, contextOf(across, { start: 96, seq: across.slice(96, 100) }, da, 5), ['GGTCTC'], DEFAULT_RULES).hard.join(' | ')).toMatch(/a recognition site/)
    // and the reverse complement of the site counts too
    const rcPlanted = target.slice(0, 120) + rc('GGTCTC') + target.slice(126)
    const dr = duplexOf(rcPlanted, m, left, right)!
    expect(duplexProblems(dr, contextOf(rcPlanted, left, dr, 5), ['GGTCTC'], DEFAULT_RULES).hard.length).toBeGreaterThan(0)
  })

  const problemsAt = (coreLen: number, rules = DEFAULT_RULES) => {
    const dd = duplexOf(target, { ...m, length: coreLen }, left, { start: 100 + coreLen, seq: target.slice(100 + coreLen, 104 + coreLen) })!
    return duplexProblems(dd, contextOf(target, left, dd, 5), [], rules)
  }

  it('takes the limits as they are: a core of 20 nt and a core of 110 nt are fine, 19 nt is too short and 111 nt is one over', () => {
    expect(problemsAt(20).hard).toEqual([])
    expect(problemsAt(110).hard).toEqual([])
    expect(problemsAt(19).hard.join(' | ')).toMatch(/the core of 19 nt is shorter than the 20 nt/)
    expect(problemsAt(111).hard.join(' | ')).toMatch(/the core of 111 nt is 1 nt over the limit of 110 nt/)
  })

  it('takes an oligo of exactly 120 nt and refuses one of 121 nt (the limit of the core lifted so that only the oligo decides)', () => {
    const lifted = { ...DEFAULT_RULES, maxDuplexCore: 200 }
    expect(problemsAt(116, lifted).hard).toEqual([])
    expect(problemsAt(117, lifted).hard.join(' | ')).toMatch(/the top oligo of 121 nt is 1 nt over the limit of 120 nt/)
  })

  it('takes a clamp of exactly 3 G/C in the last five nt and names one of 2', () => {
    const ringOf = (end: string) => 'ACGT' + 'GCAGTCCAGTCAGTAGCTA' + end + randomDna(100, 4, ALL_SITES)
    const check = (end: string) => {
      const ring = ringOf(end)
      const dd = duplexOf(ring, { id: 'w', name: 'w', start: 4, length: 24 }, { start: 0, seq: ring.slice(0, 4) }, { start: 28, seq: ring.slice(28, 32) })!
      return duplexProblems(dd, contextOf(ring, { start: 0, seq: ring.slice(0, 4) }, dd, 5), [], DEFAULT_RULES).clamp.filter((c) => c.includes('top oligo'))
    }
    expect(check('AAGCG')).toEqual([])
    expect(check('AAAGC').join(' | ')).toMatch(/the last five nt of the top oligo carry 2 G\/C \(minimum 3\)/)
  })
})

describe('the simulation reads the duplex from its two oligos, so a wrong oligo is a problem of the plan', () => {
  const geo = enzymeGeometry('BsaI')!
  it('gives the piece of a duplex whose oligos pair over the core and says why where they do not', () => {
    const core = randomDna(40, 5, ALL_SITES)
    const top = 'AATG' + core
    const bottom = rc(core + 'GCTA')
    const ok = duplexPiece(top, bottom, 4, 4, [geo.enzyme])
    if (typeof ok === 'string') throw new Error(ok)
    expect(ok.piece).toMatchObject({ top, left: 'AATG', right: 'GCTA', sites: 0 })
    expect(ok.molecule).toBe(top + 'GCTA')
    const wrong = duplexPiece(top, rc(core.slice(0, 30) + (core[30] === 'A' ? 'C' : 'A') + core.slice(31) + 'GCTA'), 4, 4, [geo.enzyme])
    expect(wrong).toMatch(/do not pair over their core/)
    expect(duplexPiece('AATGGGTCTCAAAAAAAAAAAAAAAAAAAA', rc('GGTCTCAAAAAAAAAAAAAAAAAAAAGCTA'), 4, 4, [geo.enzyme])).toMatch(/a recognition site/)
  })

  it('ligates a duplex between two pieces only when its overhangs pair with theirs', () => {
    const left = { top: 'CCCC', sites: 0, left: null, right: 'AATG', start: 0 }
    const core = randomDna(30, 6, ALL_SITES)
    const dup = duplexPiece('AATG' + core, rc(core + 'GCTA'), 4, 4, [geo.enzyme])
    if (typeof dup === 'string') throw new Error(dup)
    const right = { top: 'TTTT', sites: 0, left: 'GCTA', right: null, start: 0 }
    expect(joinInOrder([left, dup.piece, right])?.sequence).toBe('CCCC' + 'AATG' + core + 'TTTT')
    expect(joinInOrder([left, dup.piece, { ...right, left: 'GCTT' }])).toBeNull()
  })
})

describe('where a duplex stands in a plan', () => {
  it('may stand beside another duplex: both present the same overhang at their junction', () => {
    const p = must(planOf([part('A', 600, 1), duplexPart(70, 5, 'D1'), duplexPart(70, 8, 'D2'), part('B', 600, 3), part('C', 600, 4)]))
    expect(p.made!.map((m) => m.id)).toEqual(['D1', 'D2'])
    const between = p.junctions.find((j) => j.leftPart === 'D1' && j.rightPart === 'D2')!.sequence
    const [d1, d2] = p.made!.map((m) => m.oligos.map((i) => p.primers[i]))
    expect(d1[1].sequence.startsWith(rc(between))).toBe(true) // the bottom oligo of D1 presents the complement of the overhang at its 5' end
    expect(d2[0].sequence.startsWith(between)).toBe(true) // the top oligo of D2 presents the overhang itself
  })

  it('is joined in the closing reaction of a two-step plan, never inside a chain of parts joined before', () => {
    const p = must(planOf(around(80, 5), { stages: 'two-step' }))
    expect(p.verification.circleEqualsTarget).toBe(true)
    const entry = p.amplicons.find((a) => a.made)!
    expect(entry.stage).toBe(2)
  })

  it('is the first part of the list as well: the circle has no first part', () => {
    const p = must(planOf([duplexPart(80, 5), part('A', 600, 1), part('B', 600, 3), part('C', 600, 4)]))
    expect(p.verification.circleEqualsTarget).toBe(true)
    expect(p.made![0].id).toBe('Duplex')
  })
})

describe('a part that is made from oligos carries no bases of its neighbour', () => {
  // a short part (30 bp) beside such a part is carried on the primer of its OTHER neighbour: the duplex has no primer, and the tiles of an overlap-extension part are no place for a neighbour's bases
  it.each([['annealed'], ['overlap']] as const)('%s: no way to hand the short part to it is offered', (way) => {
    const short = part('S', 30, 11)
    const made: CloningPart = { ...part('M', 90, 12), madeBy: way }
    const variants = carriedVariants([part('B', 600, 3), short, made, part('C', 600, 4)], new Set(['S']))
    expect(typeof variants).not.toBe('string')
    for (const v of variants as Exclude<typeof variants, string>) {
      const host = v.parts.find((p) => p.id === 'M')!
      expect(host.carriedLeft ?? [], `${way}: the made part carries on its left`).toEqual([])
      expect(host.carriedRight ?? [], `${way}: the made part carries on its right`).toEqual([])
    }
  })

  it('is not carried by a neighbour although its ends take no primer, where another part has to be carried: the duplex stays a duplex', () => {
    const atRich = (len: number, seed: number) => [...randomDna(len, seed)].map((c, i) => (i % 9 === 0 ? c : c === 'G' ? 'A' : c === 'C' ? 'T' : c)).join('')
    const plain: CloningPart = { id: 'Y', name: 'Y', sequence: atRich(60, 201) }
    const duplex: CloningPart = { id: 'X', name: 'X', sequence: atRich(60, 301), madeBy: 'annealed' }
    const p = must(planOf([part('A', 600, 1), plain, part('B', 600, 3), duplex, part('C', 600, 4)]))
    const members = p.parts.flatMap((s) => s.members ?? [])
    expect(members.find((m) => m.id === 'Y')?.carried).toBe(true)
    expect(members.find((m) => m.id === 'X')?.carried).toBe(false)
    expect(p.made?.map((m) => `${m.id}:${m.mode}`)).toEqual(['X:annealed'])
  })
})

describe('a duplex whose clamp cannot be kept by any pair of windows', () => {
  // a duplex near the longest part has few pairs of windows to choose from (the reach of the windows is 8 nt on each side)
  it('is planned with the miss labelled on the oligo and in the warnings of the plan, not refused', () => {
    const p = must(planOf(around(120, 2)))
    const bottom = p.primers.find((q) => q.madeFor === 'annealed' && q.direction === 'reverse')!
    expect(bottom.warning).toBe('the last five nt carry 1 G/C (minimum 3)')
    expect(p.warnings).toContain(`${bottom.name}: the last five nt carry 1 G/C (minimum 3)`)
    expect(p.verification.circleEqualsTarget).toBe(true)
  })
})

describe('a duplex needs no primer, so nothing of the plan names it', () => {
  // The repeat Z (a tandem repeat of 152 bp, no 3' end of it is unique) used to be refused, and the failure named it and never the duplex. Since 08.12.2026 (issues #243 and #240) its ends take primers
  // whose labels say how many sites their 3' ends match, so the plan exists; the duplex still has no primer, no label and no problem of its own.
  it('plans the repeat with labelled primers, and the duplex whose ends could not be primed either has none and no problem named after it', () => {
    const duplex: CloningPart = { id: 'X', name: 'X', sequence: 'CAGT'.repeat(25), madeBy: 'annealed' }
    const repeat: CloningPart = { id: 'Z', name: 'Z', sequence: 'TTGA'.repeat(38) }
    const p = must(planOf([part('A', 600, 1), duplex, part('B', 600, 3), repeat, part('C', 600, 4)]))
    const ofRepeat = p.primers.filter((q) => q.template === 'Z')
    expect(ofRepeat).toHaveLength(2)
    expect(ofRepeat.every((q) => /its 3′ end matches (at least )?\d+ sites of the template/.test(q.warning ?? ''))).toBe(true)
    const ofDuplex = p.primers.filter((q) => q.madeFor === 'annealed')
    expect(ofDuplex).toHaveLength(2)
    expect(ofDuplex.every((q) => !(q.warning ?? '').includes('sites of the template'))).toBe(true)
    expect(p.verification.problems.some((s) => s.startsWith('X:'))).toBe(false)
  })
})

describe('the parts that the carrying code offers to a neighbour leave out a part that is made from oligos', () => {
  const atRich = (len: number, seed: number) => [...randomDna(len, seed)].map((c, i) => (i % 9 === 0 ? c : c === 'G' ? 'A' : c === 'C' ? 'T' : c)).join('')

  it.each([['annealed'], ['overlap']] as const)('%s: not as a part too short to be amplified, not as one whose ends take no primer, not as one that is carried in halves', (way) => {
    const plain = (id: string, len: number, seed: number): CloningPart => ({ id, name: id, sequence: atRich(len, seed) })
    const made = (id: string, len: number, seed: number): CloningPart => ({ ...plain(id, len, seed), madeBy: way })
    const short = [plain('S1', 30, 1), made('S2', 30, 2)]
    expect([...tooShortToAmplify(short)]).toEqual(['S1'])
    const unprimable = [plain('U1', 60, 3), made('U2', 60, 4)]
    expect([...unprimableButCarriable(unprimable, new Set())]).toEqual(['U1'])
    const long = [plain('L1', 100, 5), made('L2', 100, 6)]
    expect([...unprimableButSplittable(long, new Set())]).toEqual(['L1'])
  })
})
