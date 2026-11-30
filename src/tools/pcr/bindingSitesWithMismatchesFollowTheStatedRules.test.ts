// The binding sites WITH MISMATCHES of a primer (mismatchedBindingSites.ts): the rules of the search worked out by hand on small cases, and the search compared on thousands of random
// cases with a reference that reads the same rules another way (a window of k + m bases that holds exactly m mismatches and ends on a paired base), and the exact sites compared
// with the exact search. Expected values come from how the cases are BUILT (a primer planted in a template with a base changed at a stated place), never from the code under test.
// The independent reading, by a program that shares no code with the app, is dev/pcr-mismatch/.
import { describe, expect, it } from 'vitest'
import { findBindingSites, type BindingSite } from './inSilicoPcr'
import { MAX_IN_TERMINAL_REGION, MAX_MISMATCHES, TERMINAL_REGION, findMismatchedBindingSites } from './mismatchedBindingSites'
import { mulberry32 } from '../codon/rng'
import { basesFrom, dna, rc } from '../cloning/cloningTestSequences'

const COMP: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }
/** A base other than `b`, chosen by the number `pick`. */
const otherThan = (b: string, pick = 0): string => 'ACGT'.replace(b, '')[pick % 3]
/** `s` with the base `fromEnd` places from its 3' end (1 = the last base) replaced by another one. */
const changeFromEnd = (s: string, fromEnd: number, pick = 0): string => {
  const i = s.length - fromEnd
  return s.slice(0, i) + otherThan(s[i], pick) + s.slice(i + 1)
}
const changeAll = (s: string, ...places: number[]): string => places.reduce((acc, p) => changeFromEnd(acc, p), s)
/** `host` with `piece` written over it from 0-based `at`. */
const plantAt = (host: string, piece: string, at: number): string => host.slice(0, at) + piece + host.slice(at + piece.length)
const fwd = (sites: BindingSite[]) => sites.filter((s) => s.strand === 1)
const rev = (sites: BindingSite[]) => sites.filter((s) => s.strand === -1)
const fromEnds = (s: BindingSite) => (s.mismatches ?? []).map((m) => m.fromEnd)

describe('the rules of a binding site with mismatches (the Primer-BLAST defaults)', () => {
  it('states the defaults it follows: at most 5 mismatches, at most 1 of them among the last 5 bases', () => {
    expect(MAX_MISMATCHES).toBe(5)
    expect(TERMINAL_REGION).toBe(5)
    expect(MAX_IN_TERMINAL_REGION).toBe(1)
  })

  // A 25 nt primer. Counted from its 3' end: base 1 = A, 2 = T, 3 = G, 4 = C, 5 = A, 6 = C, 7 = T, 8 = A, 9 = C, 10 = G, ...
  const primer = 'GATCCTGAAGCTTAGGCATCACGTA'
  const P = { name: 'p', sequence: primer }
  const found = (template: string, k = 12, max = 5, circular = false) => findMismatchedBindingSites(template, circular, P, k, max)

  it('finds a forward site whose base 7 from the 3\' end does not pair, and names the mismatch: its place, the primer base, and the base of the template strand it faces', () => {
    const decoy = changeFromEnd(primer, 7)
    const tpl = plantAt(dna(200, 3), decoy, 60)
    expect(findBindingSites(tpl, false, P, 12)).toEqual([]) // no exact site: the last 12 bases do not all pair
    const sites = found(tpl)
    expect(sites).toHaveLength(1)
    const [s] = sites
    expect([s.pos3, s.strand, s.primerLen]).toEqual([85, 1, 25]) // the planted 25 bases end at 1-based position 60 + 25
    // the base the primer carries there, and the complement of the top-strand base (the template strand is the bottom strand)
    expect(s.mismatches).toEqual([{ fromEnd: 7, primerBase: primer[25 - 7], templateBase: COMP[decoy[25 - 7]] }])
  })

  it('finds a reverse site the same way, the base it faces read from the top strand', () => {
    const decoy = rc(changeFromEnd(primer, 4)) // the top strand holds the reverse complement of the changed primer
    const tpl = plantAt(dna(200, 4), decoy, 80)
    const sites = found(tpl)
    expect(sites).toHaveLength(1)
    const [s] = sites
    // the primer's 3' base faces the leftmost base of the planted piece: 1-based position 81; its base 4 from the 3' end faces the 4th base of the piece
    expect([s.pos3, s.strand]).toEqual([81, -1])
    expect(s.mismatches).toEqual([{ fromEnd: 4, primerBase: primer[25 - 4], templateBase: decoy[3] }])
  })

  it('lists no site that the exact search has: a mismatch beyond the 12 bases of the exact window leaves an exact site', () => {
    const tpl = plantAt(dna(200, 5), changeFromEnd(primer, 13), 60)
    expect(findBindingSites(tpl, false, P, 12)).toHaveLength(1)
    expect(found(tpl)).toEqual([])
  })

  it('a mismatch at the 3\' terminal base is a site (one, even at the very 3\' end, does not prevent a site) and is named base 1', () => {
    const [s] = found(plantAt(dna(200, 6), changeFromEnd(primer, 1), 40))
    expect(fromEnds(s)).toEqual([1])
  })

  it('two mismatches among the last five bases make no site; one there and one beyond make one; two beyond make one', () => {
    const at = (...places: number[]) => found(plantAt(dna(200, 7), changeAll(primer, ...places), 50))
    expect(at(1, 2)).toEqual([])
    expect(at(2, 5)).toEqual([])
    expect(at(1, 5)).toEqual([])
    expect(fromEnds(at(5, 6)[0])).toEqual([5, 6]) // base 5 is the last of the five, base 6 is beyond
    expect(fromEnds(at(3, 9)[0])).toEqual([3, 9])
    expect(fromEnds(at(6, 9)[0])).toEqual([6, 9])
  })

  it('allows 5 mismatches in all and not 6, and not more than the search is set to', () => {
    const five = changeAll(primer, 6, 8, 10, 12, 14) // the walk meets 5 mismatches and has 12 paired bases at base 17
    const six = changeAll(primer, 6, 8, 10, 12, 14, 16)
    const at = (decoy: string, max = 5) => found(plantAt(dna(200, 8), decoy, 50), 12, max)
    expect(fromEnds(at(five)[0])).toEqual([6, 8, 10, 12, 14])
    expect(at(six)).toEqual([])
    expect(at(five, 4)).toEqual([]) // the same place is no site where the search is set to 4
  })

  it('reads the primer from its 3\' end until k bases have PAIRED: with k = 12 and two mismatches that is 14 bases, and what lies beyond is free (as for an exact site)', () => {
    const decoy = changeAll(primer, 7, 9, 15, 20) // two mismatches inside the 14 bases, two beyond
    const [s] = found(plantAt(dna(200, 9), decoy, 50))
    expect(fromEnds(s)).toEqual([7, 9])
  })

  it('k sets how many bases must pair: a mismatch at base 14 is beyond the window at k = 12 (the exact search has the site) and inside it at k = 16 and k = 20', () => {
    const tpl = plantAt(dna(200, 10), changeFromEnd(primer, 14), 50)
    expect(found(tpl, 12)).toEqual([])
    expect(fromEnds(found(tpl, 16)[0])).toEqual([14])
    expect(fromEnds(found(tpl, 20)[0])).toEqual([14])
    expect(found(tpl, 25)).toEqual([]) // the 25 nt primer pairs 24 bases at most
  })

  it('searches nothing for 0 mismatches, and a primer with an ambiguity code has no site', () => {
    const tpl = plantAt(dna(200, 11), changeFromEnd(primer, 7), 50)
    expect(found(tpl, 12, 0)).toEqual([])
    expect(findMismatchedBindingSites(tpl, false, { name: 'p', sequence: `${primer.slice(0, 24)}N` }, 12, 5)).toEqual([])
  })

  it('a template base that is no A, C, G or T never pairs: it is a mismatch where a primer base meets it', () => {
    const decoy = primer.slice(0, 25 - 8) + 'N' + primer.slice(25 - 7) // an N where the base 8 from the 3' end lies
    const [s] = found(plantAt(dna(200, 12), decoy, 50))
    expect(s.mismatches).toEqual([{ fromEnd: 8, primerBase: primer[25 - 8], templateBase: 'N' }])
  })

  it('on a circle a site whose walk crosses the origin is found, forward and reverse, and the same molecule read as a line has none', () => {
    const middle = dna(95, 13)
    // forward: the circle reads the first 19 bases of the changed primer at the END of the template and the last 6 at its START; the 3' base is template base 6 and the walk
    // of 13 bases goes left over the origin. The mismatch (base 9 from the 3' end) lies on the far side of the origin.
    const decoy = changeFromEnd(primer, 9)
    const wrapped = decoy.slice(19) + middle + decoy.slice(0, 19)
    expect(fwd(found(wrapped, 12, 5, true)).map((s) => [s.pos3, fromEnds(s)])).toEqual([[6, [9]]])
    expect(found(wrapped, 12, 5, false)).toEqual([])
    // reverse: the top strand holds the reverse complement of the changed primer, its first 6 bases at the END of the template, the rest at the START; the primer's 3' base faces
    // the first of the 6 (1-based position n - 5) and the walk goes right over the origin
    const piece = rc(decoy)
    const wrappedRev = piece.slice(6) + middle + piece.slice(0, 6)
    expect(rev(found(wrappedRev, 12, 5, true)).map((s) => [s.pos3, fromEnds(s)])).toEqual([[wrappedRev.length - 5, [9]]])
    expect(found(wrappedRev, 12, 5, false)).toEqual([])
  })

  it('a site never runs off the end of a line, and a circle shorter than the walk has none', () => {
    const decoy = changeFromEnd(primer, 7)
    // the template starts after the first 15 bases of the planted piece: the 3' base is its 10th base and the walk of 13 bases would have to start before it
    expect(found(decoy.slice(15) + dna(60, 14))).toEqual([])
    expect(found(decoy.slice(0, 12), 12, 5, true)).toEqual([])
  })

  it('a primer too short to pair k bases after its mismatches has no site with mismatches, and one that can has', () => {
    const short = primer.slice(0, 14) // 14 nt: three mismatches would leave 11 paired bases
    const at = (decoy: string) => findMismatchedBindingSites(plantAt(dna(200, 15), decoy, 50), false, { name: 's', sequence: short }, 12, 5)
    expect(at(changeAll(short, 6, 8, 10))).toEqual([])
    expect(fromEnds(at(changeFromEnd(short, 6))[0])).toEqual([6])
  })
})

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// A reference that reads the rules another way. A site of a primer of length L on one strand at one position has m mismatches when the window of its last k' + m bases (k' = min(k, L))
// holds exactly m mismatches, its 5'-most base pairs, and at most one mismatch lies among the last five bases. For one alignment exactly one m can hold (a longer window ends on a
// mismatch or holds more of them; a shorter one holds fewer than k' paired bases), so the first m that holds is the site's.
interface RefSite {
  pos3: number
  strand: 1 | -1
  fromEnds: number[]
}
function referenceSites(template: string, circular: boolean, primer: string, k: number, maxMismatches: number): RefSite[] {
  const n = template.length
  const L = primer.length
  const kk = Math.min(k, L)
  const out: RefSite[] = []
  const baseAt = (idx: number): string | null => {
    if (circular) return template[((idx % n) + n) % n]
    return idx >= 0 && idx < n ? template[idx] : null
  }
  for (let i = 0; i < n; i++) {
    for (const strand of [1, -1] as const) {
      for (let m = 0; m <= maxMismatches; m++) {
        const width = kk + m
        if (width > L) break
        const wrong: number[] = []
        let onTemplate = true
        for (let j = 0; j < width; j++) {
          const t = baseAt(strand === 1 ? i - j : i + j)
          if (t === null) {
            onTemplate = false
            break
          }
          const p = primer[L - 1 - j]
          if (!(strand === 1 ? t === p : t === COMP[p])) wrong.push(j + 1)
        }
        if (!onTemplate) break
        if (wrong.length !== m) continue
        if (m > 0 && wrong[wrong.length - 1] === width) continue // the 5'-most base of the window must pair
        if (wrong.filter((w) => w <= TERMINAL_REGION).length > MAX_IN_TERMINAL_REGION) continue
        out.push({ pos3: i + 1, strand, fromEnds: wrong })
        break
      }
    }
  }
  return out.sort((a, b) => a.pos3 - b.pos3 || a.strand - b.strand)
}

describe('the search against a reference that reads the rules as a window of k + m bases', () => {
  /** A primer cut from a template (or its reverse complement), a template with decoys of the primer's 3' end planted over it on either strand, changed in a few places, also over the origin. */
  function randomCase(seed: number) {
    const rnd = mulberry32(seed)
    const n = 40 + Math.floor(rnd() * 360)
    const circular = rnd() < 0.5
    let template = basesFrom(n, rnd)
    if (rnd() < 0.15) {
      const at = Math.floor(rnd() * n)
      template = template.slice(0, at) + 'N' + template.slice(at + 1)
    }
    const L = 10 + Math.floor(rnd() * 22)
    const from = Math.floor(rnd() * Math.max(1, n - L))
    let primer = template.slice(from, from + L).replace(/[^ACGT]/g, 'A')
    if (rnd() < 0.5) primer = rc(primer)
    const planted = Math.floor(rnd() * 4)
    for (let d = 0; d < planted; d++) {
      let piece = primer.slice(Math.floor(rnd() * Math.max(1, primer.length - 12)))
      const changes = Math.floor(rnd() * 5)
      for (let c = 0; c < changes; c++) piece = changeFromEnd(piece, 1 + Math.floor(rnd() * piece.length), Math.floor(rnd() * 3))
      if (rnd() < 0.5) piece = rc(piece)
      const where = Math.floor(rnd() * n)
      if (circular) {
        for (let q = 0; q < piece.length; q++) {
          const idx = (where + q) % n
          template = template.slice(0, idx) + piece[q] + template.slice(idx + 1)
        }
      } else if (where + piece.length <= n) template = plantAt(template, piece, where)
    }
    return { template, circular, primer, k: 10 + Math.floor(rnd() * 11), max: 1 + Math.floor(rnd() * 5) }
  }

  it('finds the sites of the reference, with the places of their mismatches, on 4000 random cases (circular and linear, both strands, k from 10 to 20, 1 to 5 mismatches)', () => {
    let withSites = 0
    let acrossOrigin = 0
    let total = 0
    for (let seed = 1; seed <= 4000; seed++) {
      const c = randomCase(seed)
      const mine = findMismatchedBindingSites(c.template, c.circular, { name: 'p', sequence: c.primer }, c.k, c.max)
      const ref = referenceSites(c.template, c.circular, c.primer, c.k, c.max).filter((r) => r.fromEnds.length > 0)
      expect(mine.map((s) => [s.pos3, s.strand, fromEnds(s)]), `seed ${seed}`).toEqual(ref.map((r) => [r.pos3, r.strand, r.fromEnds]))
      if (mine.length) withSites++
      if (c.circular && mine.some((s) => (s.strand === 1 ? s.pos3 < c.k + c.max : s.pos3 > c.template.length - c.k - c.max))) acrossOrigin++
      total += mine.length
    }
    // the cases are not vacuous: sites were found, and some of them lie where the walk crosses the origin
    expect(withSites).toBeGreaterThan(1000)
    expect(acrossOrigin).toBeGreaterThan(50)
    expect(total).toBeGreaterThan(1000)
  })

  it('the exact sites of the reference are the sites of the exact search, case by case (so the reference reads what the exact search reads)', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const c = randomCase(seed + 50000)
      const exact = findBindingSites(c.template, c.circular, { name: 'p', sequence: c.primer }, c.k)
      const ref = referenceSites(c.template, c.circular, c.primer, c.k, 0)
      expect(exact.map((s) => [s.pos3, s.strand]), `seed ${seed}`).toEqual(ref.map((r) => [r.pos3, r.strand]))
    }
  })

  it('never lists an exact site, never lists a site twice, and keeps to the rules in every site it lists', () => {
    for (let seed = 1; seed <= 1500; seed++) {
      const c = randomCase(seed + 90000)
      const mine = findMismatchedBindingSites(c.template, c.circular, { name: 'p', sequence: c.primer }, c.k, c.max)
      const exact = new Set(findBindingSites(c.template, c.circular, { name: 'p', sequence: c.primer }, c.k).map((s) => `${s.pos3}:${s.strand}`))
      const keys = mine.map((s) => `${s.pos3}:${s.strand}`)
      expect(new Set(keys).size).toBe(keys.length)
      for (const key of keys) expect(exact.has(key), `seed ${seed} ${key}`).toBe(false)
      for (const s of mine) {
        expect(s.mismatches!.length).toBeGreaterThanOrEqual(1)
        expect(s.mismatches!.length).toBeLessThanOrEqual(c.max)
        expect(s.mismatches!.filter((m) => m.fromEnd <= TERMINAL_REGION).length).toBeLessThanOrEqual(MAX_IN_TERMINAL_REGION)
        expect(s.mismatches!.map((m) => m.fromEnd)).toEqual([...s.mismatches!.map((m) => m.fromEnd)].sort((a, b) => a - b)) // nearest the 3' end first
        expect(s.primerLen).toBe(c.primer.length)
      }
    }
  })
})
