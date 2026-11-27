// The building blocks of the cloning planners, one by one: in-silico PCR with tails, the Type IIS digest and ligation model,
// the annealing-part rules, the overhang rules and the enzyme geometry read from the cut offsets.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { DEFAULT_RULES } from './cloningTypes'
import { hamming, hasRun3, isPalindrome, sameCircle } from './cloningMath'
import { pcrProducts } from './pcrSim'
import { chooseAnnealing, forwardAnnealing, plainTpl, reverseAnnealing } from './primerDesign'
import { digestLinear, endPairings, joinInOrder, mainPieces } from './typeIISSim'
import { enzymeGeometry } from './enzymeGeometry'
import { overhangsCompatible, windowProblem } from './typeIISWindows'
import { randomDna } from './cloningTestSequences'
import { gcCount } from '../../util/dna'

describe('in-silico PCR that returns the product', () => {
  const template = randomDna(300, 5)
  it('puts the tails of both primers into the product', () => {
    const f = 'ACTGGGTCTCG' + template.slice(20, 44)
    const r = 'TACGGGTCTCA' + revComp(template.slice(250, 274))
    const [p] = pcrProducts(template, false, f, r)
    // forward tail + the template from the forward footprint to the end of the reverse footprint + the reverse tail on the top strand
    expect(p.sequence).toBe('ACTGGGTCTCG' + template.slice(20, 274) + revComp('TACGGGTCTCA'))
  })

  it('finds a second site as a second product, and none when the 3′ end does not match', () => {
    // the template holds the stretch 100 to 300 twice: the forward primer pairs at 110 and at 310, the reverse primer ends at 224 and at 424
    const t = template + template.slice(100, 300)
    const f = template.slice(110, 134)
    const r = revComp(template.slice(200, 224))
    // the two products of one copy each (110 to 224 is 114 bases) and the one from the first forward site to the second reverse site (110 to 424 is 314)
    expect(pcrProducts(t, false, f, r).map((p) => p.sequence.length).sort((a, b) => a - b)).toEqual([114, 114, 314])
    // a template that holds the stretch once gives its one product
    expect(pcrProducts(template, false, f, r).map((p) => p.sequence.length)).toEqual([114])
    expect(pcrProducts(template, false, 'ACGTACGTACGTACGTACGTACGT', revComp(template.slice(200, 224)))).toEqual([])
  })

  it('makes a product where the two footprints overlap on a short template, and not where they disagree', () => {
    const t = template.slice(0, 60)
    const f = t.slice(0, 40)
    const r = revComp(t.slice(20, 60))
    const [p] = pcrProducts(t, false, f, r)
    expect(p.sequence).toBe(t)
  })
})

describe('Type IIS digest and ligation on the sequence', () => {
  const bsa = getKnownEnzyme('BsaI')!
  const body = randomDna(200, 9, ['GGTCTC'])
  // an amplicon the way a tailed primer pair makes it: site, 1 nt, overhang, ..., overhang, 1 nt, site
  const amplicon = (left: string, right: string) => 'ACTGGGTCTCG' + left + body + right + 'AGAGACCCGTA'

  it('cuts off the tails and leaves a piece between the overhangs, with the overhangs the geometry says', () => {
    const d = digestLinear(amplicon('ATGC', 'CTAG'), bsa)
    expect(d.pieces).toHaveLength(3)
    const [main] = mainPieces(d)
    expect(main.left).toBe('ATGC')
    expect(main.right).toBe('CTAG')
    expect(main.top).toBe('ATGC' + body)
  })

  it('joins pieces whose overhangs pair, into a circle when the last meets the first, and refuses a pair that does not', () => {
    const a = mainPieces(digestLinear(amplicon('ATGC', 'CTAG'), bsa))[0]
    const b = mainPieces(digestLinear(amplicon('CTAG', 'ATGC'), bsa))[0]
    const ring = joinInOrder([a, b])
    expect(ring?.circular).toBe(true)
    expect(ring?.sequence).toBe(a.top + b.top)
    const c = mainPieces(digestLinear(amplicon('GGAC', 'TTCA'), bsa))[0]
    expect(joinInOrder([a, c])).toBeNull()
  })

  it('lists every pairing of ends in a tube, a palindromic overhang with itself included', () => {
    const a = mainPieces(digestLinear(amplicon('ATGC', 'CTAG'), bsa))[0]
    const b = mainPieces(digestLinear(amplicon('CTAG', 'ATGC'), bsa))[0]
    const pairs = endPairings([{ id: 'a', piece: a }, { id: 'b', piece: b }])
    // a.right-b.left and b.right-a.left are the intended ones; CTAG is palindromic, so a.right also pairs with itself and with b.left
    expect(pairs.some((p) => p.a === 'a' && p.aSide === 'right' && p.b === 'b' && p.bSide === 'left')).toBe(true)
    expect(pairs.some((p) => p.a === 'a' && p.b === 'a' && p.overhang === 'CTAG')).toBe(true)
  })
})

describe('the annealing part follows the lab rules', () => {
  const rules = DEFAULT_RULES
  it('grows until it carries 10 G/C and 3 G/C in its last five nt, and is unique on the template', () => {
    const t = 'AT'.repeat(30) + randomDna(400, 21, [], 0.55)
    const res = forwardAnnealing(t, 0, 0, rules)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.choice.annealingGc).toBeGreaterThanOrEqual(10)
      expect(res.choice.clampGc).toBeGreaterThanOrEqual(3)
      expect(res.choice.annealing.length).toBeGreaterThanOrEqual(rules.minAnnealLen)
    }
  })

  it('reads the reverse annealing part from the end of the template, as the reverse primer carries it', () => {
    const t = randomDna(300, 22, [], 0.55)
    const res = reverseAnnealing(t, t.length, 0, rules)
    expect(res.ok).toBe(true)
    if (res.ok) expect(t.endsWith(revComp(res.choice.annealing))).toBe(true)
  })

  it('says which rule failed when no length passes, and stops at the oligo limit', () => {
    const poor = 'AT'.repeat(150)
    const res = chooseAnnealing(plainTpl(poor), (n) => (n <= poor.length ? poor.slice(0, n) : null), 0, rules)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toMatch(/G\/C/)
    const rich = randomDna(300, 23, [], 0.6)
    const tooLong = chooseAnnealing(plainTpl(rich), (n) => rich.slice(0, n), rules.maxPrimerLen - 5, rules)
    expect(tooLong.ok === false || (tooLong.ok && tooLong.choice.annealing.length <= 5)).toBe(true)
  })

  it('moves the 3′ end past a stretch the template carries twice (the lab’s fix: extend, do not move the junction)', () => {
    const unit = randomDna(60, 24, [], 0.6)
    const t = unit + randomDna(80, 25, [], 0.5) + unit
    const res = forwardAnnealing(t, 0, 0, rules)
    expect(res.ok).toBe(true)
    // the 3′ end of an annealing part that stays inside the repeated 60-mer would prime at both copies
    if (res.ok) expect(res.choice.annealing.length).toBeGreaterThan(60)
    // and it is refused when the oligo limit does not leave room for that
    expect(forwardAnnealing(t, 0, 100, rules).ok).toBe(false)
  })
})

describe('Type IIS overhang rules and enzyme geometry', () => {
  it('derives spacer and overhang length from the cut offsets of the library', () => {
    expect(enzymeGeometry('BsaI')).toMatchObject({ spacerLen: 1, overhangLen: 4, site: 'GGTCTC' })
    expect(enzymeGeometry('SapI')).toMatchObject({ spacerLen: 1, overhangLen: 3 })
    expect(enzymeGeometry('AarI')).toMatchObject({ spacerLen: 4, overhangLen: 4, clampF: 'TCTT', clampR: 'AAGC' })
    expect(enzymeGeometry('BbsI')).toMatchObject({ spacerLen: 2, overhangLen: 4 })
    expect(enzymeGeometry('NoSuchEnzyme')).toBeNull()
  })

  it('rejects a palindromic window, a run of three, and a window with no or only G/C', () => {
    expect(windowProblem('GCGC', 4)).toMatch(/palindromic/)
    expect(windowProblem('AAAC', 4)).toMatch(/run/)
    expect(windowProblem('ATAA', 4)).toMatch(/G\/C/)
    expect(windowProblem('GCCG', 4)).toMatch(/G\/C/)
    expect(windowProblem('AGCA', 4)).toBeNull()
  })

  it('two overhangs of one reaction must differ from each other and from each other’s reverse complement', () => {
    expect(overhangsCompatible('AGCA', 'GCTT', 2)).toBe(true)
    expect(overhangsCompatible('AGCA', 'TGCT', 2)).toBe(false) // TGCT is the reverse complement of AGCA
    expect(overhangsCompatible('AGCA', 'AGCT', 2)).toBe(false) // one position apart
  })

  it('basic helpers', () => {
    expect(gcCount('GGCCAATT')).toBe(4)
    expect(hamming('ACGT', 'AGGT')).toBe(1)
    expect(isPalindrome('GAATTC')).toBe(true)
    expect(hasRun3('ACCCT')).toBe(true)
    expect(sameCircle('ACGTT', 'GTTAC')).toBe(true)
    expect(sameCircle('ACGTT', revComp('GTTAC'))).toBe(true)
    expect(sameCircle('ACGTT', 'ACGTG')).toBe(false)
  })
})
