// Type IIS design of ONE reaction (a "tube"): the molecules to join, the overhang at every junction and the two primers
// of every molecule. The overhang is READ OFF THE NATIVE SEQUENCE at the junction (the last bases of the part before,
// the first of the part after, or both), never invented, so the finished molecule equals the intended construct and
// nothing is inserted between the parts. Candidates are every window of k bases within `overhangReach` of the junction;
// each is screened (no palindrome, no run of three, 1 to k-1 G/C), its two primers are designed (a window that leaves a
// primer without a valid annealing part is no candidate), and the set of overhangs of the tube is chosen so that no
// two of them can be mistaken for one another (they differ from each other and from each other's reverse complement at
// `overhangDistance` positions) and no two windows overlap.
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import { revComp } from '../../util/dna'
import { circSlice, gcOf, hasRun3, isPalindrome, mod } from './cloningMath'
import { windowsClash } from './overhangPairing'
import { asTpl, fixedAnnealing, forwardAnnealing, reverseAnnealing, type Tpl } from './primerDesign'
import type { CloningRules } from './cloningTypes'

export interface EnzymeGeometry {
  /** The name the plan uses. */
  name: string
  enzyme: Enzyme
  /** Recognition site, upper case. */
  site: string
  /** Bases between the end of the site and the top-strand cut. */
  spacerLen: number
  overhangLen: number
  /** 5' clamp and spacer of the tail, forward and reverse. */
  clampF: string
  clampR: string
  spacerF: string
  spacerR: string
}

// The tail layouts of the lab's own tailed primers (BsaI after oDC214/215/218/219: clamp, site, 1 nt spacer, overhang;
// PaqCI after oDC114/115: TCTT or AAGC, site, 4 nt spacer, overhang). Another enzyme gets the BsaI layout with its own
// spacer length.
const LAB_LAYOUT: Record<string, { clampF: string; clampR: string; spacerF: string; spacerR: string }> = {
  AarI: { clampF: 'TCTT', clampR: 'AAGC', spacerF: 'TTGT', spacerR: 'ATTC' },
}

/** The enzyme of that name among the user's own (the enzyme manager's "custom enzymes"), or undefined. */
function customEnzymeNamed(name: string): Enzyme | undefined {
  const wanted = name.trim().toLowerCase()
  return Object.values(getCustomEnzymes()).find((e) => e?.name?.toLowerCase() === wanted)
}

export function enzymeGeometry(name: string): EnzymeGeometry | null {
  // an enzyme the library knows, or one the user made in the enzyme manager (a Type IIS enzyme of their own is offered to the window and is used like any other: the library is asked first, so the common path reads nothing else)
  const enzyme = getKnownEnzyme(name) ?? customEnzymeNamed(name)
  if (!enzyme) return null
  const site = enzyme.site.toUpperCase()
  if (/[^ACGT]/.test(site)) return null
  const spacerLen = enzyme.topSnipOffset - site.length
  const overhangLen = enzyme.bottomSnipOffset - enzyme.topSnipOffset
  if (spacerLen < 0 || overhangLen <= 0) return null
  const lab = LAB_LAYOUT[enzyme.name] ?? LAB_LAYOUT[(enzyme.aliases ?? []).find((a) => LAB_LAYOUT[a]) ?? '']
  const generic = { clampF: 'ACTG', clampR: 'TACG', spacerF: 'GAGAGAGAGAGAGAGA'.slice(0, spacerLen), spacerR: 'ATATATATATATATAT'.slice(0, spacerLen) }
  const layout = lab ?? generic
  return {
    name,
    enzyme,
    site,
    spacerLen,
    overhangLen,
    clampF: layout.clampF,
    clampR: layout.clampR,
    spacerF: layout.spacerF.slice(0, spacerLen).padEnd(spacerLen, 'A'),
    spacerR: layout.spacerR.slice(0, spacerLen).padEnd(spacerLen, 'T'),
  }
}

/** A molecule of a tube: a stretch of the construct (a part, or several parts joined in an earlier step). */
export interface Molecule {
  id: string
  name: string
  /** 0-based start in the construct and length (the construct is a circle). */
  start: number
  length: number
}

export interface PrimerDesign {
  sequence: string
  tail: string
  annealing: string
  annealingGc: number
  clampGc: number
  tm: number | null
  direction: 'forward' | 'reverse'
  /** The 3' end matches another site of the template over this many nt (the longest shared stretch accepted). */
  relaxedTo?: number
  /** The G/C rules this primer misses (see primerDesign). */
  notes?: string[]
  /** An oligo that already exists and is used as it is. */
  existing?: boolean
  /** The name that oligo has in the oligo tables. */
  existingName?: string
  /** How many bases at the 3' end of the tail are a short part the molecule carries in this primer (see DesignedPrimer.carried). */
  carried?: number
}

/**
 * Where a global position lies relative to the molecule's start: inside the molecule 0 to length - 1, behind its end
 * length, length + 1 ..., before its start -1, -2 ... (the gap around the circle is shared half and half, so a long
 * molecule does not wrap onto its own start).
 */
const relIn = (g: number, m: Molecule, n: number) => {
  const r = mod(g - m.start, n)
  return r > m.length + Math.floor((n - m.length) / 2) ? r - n : r
}

type Built = { ok: true; primer: PrimerDesign } | { ok: false; reason: string }

/** Occurrences of the recognition site in a primer, both strands (a palindromic site counts once per place). */
function sitesIn(seq: string, site: string): number {
  const rc = revComp(site)
  const count = (q: string) => {
    let n = 0
    for (let i = seq.indexOf(q); i >= 0; i = seq.indexOf(q, i + 1)) n++
    return n
  }
  return rc === site ? count(site) : count(site) + count(rc)
}

/**
 * The forward primer of molecule `m` for a window starting at global position `windowStart` (null: a plain outer primer at the
 * molecule's start). `template` is the molecule's own sequence.
 */
export function forwardPrimer(target: string, m: Molecule, template: string | Tpl, windowStart: number | null, geo: EnzymeGeometry | null, rules: CloningRules, outerTail = '', avoidSite: string | null = null, alsoAvoid: readonly string[] = []): Built {
  const n = target.length
  const t = asTpl(template)
  // short parts carried in this molecule's primers lie before `lo` (and from `hi` on): the annealing part starts at `lo` at the earliest
  const lo = t.lo ?? 0
  const hi = t.hi ?? m.length
  const relS = windowStart === null ? 0 : relIn(windowStart, m, n)
  if (relS >= m.length) return { ok: false, reason: 'the window lies beyond the molecule' }
  // The lab's convention: the annealing part begins where the overhang window ends (or at the molecule's first base, whichever
  // is later). The window, and whatever lies between it and the annealing part, are native bases carried in the tail.
  const from = windowStart === null ? lo : Math.max(lo, relS + (geo ? geo.overhangLen : 0))
  if (from >= hi) return { ok: false, reason: 'the window leaves no room for an annealing part inside the molecule' }
  const native = windowStart !== null ? circSlice(target, windowStart, from - relS) : circSlice(target, m.start, lo)
  const fixed = windowStart === null || !geo ? '' : geo.clampF + geo.site + geo.spacerF
  const tail = windowStart === null ? outerTail + native : fixed + native
  const res = forwardAnnealing(template, from, tail.length, rules)
  if (!res.ok) return { ok: false, reason: res.reason }
  const c = res.choice
  const sequence = tail + c.annealing
  // the clamp, the site and the bases behind it must not form a second site (that would cut the amplicon again)
  if (geo && windowStart !== null && sitesIn(sequence, geo.site) !== 1) return { ok: false, reason: `the tail and the template form a second ${geo.name} site` }
  if (windowStart === null && avoidSite && sitesIn(sequence, avoidSite) !== 0) return { ok: false, reason: 'the outer tail carries a recognition site of the enzyme' }
  if (alsoAvoid.some((s) => sitesIn(sequence, s) !== 0)) return { ok: false, reason: 'the tail and the template form a recognition site of another enzyme of the tube' }
  // an outer primer's native bases are the short parts the molecule carries in front of its annealing part
  return { ok: true, primer: { sequence, tail, annealing: c.annealing, annealingGc: c.annealingGc, clampGc: c.clampGc, tm: c.tm, direction: 'forward', relaxedTo: c.relaxedTo, notes: c.notes, ...(windowStart === null && native ? { carried: native.length } : {}) } }
}

/** The reverse primer of molecule `m` for a window starting at `windowStart` (null: a plain outer primer at the molecule's end). */
export function reversePrimer(target: string, m: Molecule, template: string | Tpl, windowStart: number | null, k: number, geo: EnzymeGeometry | null, rules: CloningRules, outerTail = '', avoidSite: string | null = null, alsoAvoid: readonly string[] = []): Built {
  const n = target.length
  const t = asTpl(template)
  // short parts carried in this molecule's primers lie from `hi` on (and before `lo`): the annealing part ends at `hi` at the latest
  const lo = t.lo ?? 0
  const hi = t.hi ?? m.length
  const windowRel = windowStart === null ? m.length : relIn(windowStart, m, n) // where the window starts, relative to the molecule
  const end = windowRel + (windowStart === null ? 0 : k) // exclusive end of the window, relative
  // the lab's convention (see forwardPrimer): the annealing part ends where the window starts, or at the molecule's last base
  const to = Math.min(hi, windowRel)
  if (to <= lo) return { ok: false, reason: 'the window lies before the molecule' }
  const native = end > to ? revComp(circSlice(target, m.start + to, end - to)) : ''
  const fixed = windowStart === null || !geo ? '' : geo.clampR + geo.site + geo.spacerR
  const tail = windowStart === null ? outerTail + native : fixed + native
  const res = reverseAnnealing(template, to, tail.length, rules)
  if (!res.ok) return { ok: false, reason: res.reason }
  const c = res.choice
  const sequence = tail + c.annealing
  if (geo && windowStart !== null && sitesIn(sequence, geo.site) !== 1) return { ok: false, reason: `the tail and the template form a second ${geo.name} site` }
  if (windowStart === null && avoidSite && sitesIn(sequence, avoidSite) !== 0) return { ok: false, reason: 'the outer tail carries a recognition site of the enzyme' }
  if (alsoAvoid.some((s) => sitesIn(sequence, s) !== 0)) return { ok: false, reason: 'the tail and the template form a recognition site of another enzyme of the tube' }
  return { ok: true, primer: { sequence, tail, annealing: c.annealing, annealingGc: c.annealingGc, clampGc: c.clampGc, tm: c.tm, direction: 'reverse', relaxedTo: c.relaxedTo, notes: c.notes, ...(windowStart === null && native ? { carried: native.length } : {}) } }
}

/** An existing oligo as the outer primer of a chain: its annealing part is found on the template, the rest is its tail. */
export function fixedOuterPrimer(template: string | Tpl, oligo: string, direction: 'forward' | 'reverse', label: string, name?: string): Built {
  const r = fixedAnnealing(template, oligo, direction)
  if (!r) return { ok: false, reason: `the oligo given for the ${direction === 'forward' ? 'start' : 'end'} of ${label} does not anneal there (its 3′ end does not match the template over 12 nt or more)` }
  return { ok: true, primer: { sequence: oligo.toUpperCase(), tail: r.tail, annealing: r.annealing, annealingGc: r.annealingGc, clampGc: r.clampGc, tm: r.tm, direction, existing: true, existingName: name } }
}

export interface WindowCandidate {
  /** Global 0-based start of the k-base window. */
  start: number
  seq: string
  gc: number
  score: number
  /** The enzyme whose overhang this window is (one tube can hold several; each junction is cut by one of them). */
  geo: EnzymeGeometry
  /** The forward primer of the molecule after the junction and the reverse primer of the one before it. */
  forward: PrimerDesign
  reverse: PrimerDesign
  /** Where the window lies relative to the junction: "last 4 bases of Left", "first base of Right and last 3 of Left" ... */
  where: string
  /** One of its primers has a second binding site on the template (see primerDesign relaxedTo). */
  relaxed: boolean
}

function describeWindow(start: number, k: number, junction: number, n: number, left: string, right: string): string {
  const relStart = mod(start - junction + Math.floor(n / 2), n) - Math.floor(n / 2) // negative: before the junction
  const before = Math.max(0, Math.min(k, -relStart))
  const after = k - before
  if (relStart + k < 0) return `${k} bases ${-relStart - k} nt before the end of ${left}`
  if (before === k) return `last ${k} bases of ${left}`
  if (after === k) return relStart === 0 ? `first ${k} bases of ${right}` : `${k} bases ${relStart} nt into ${right}`
  return `last ${before} base${before === 1 ? '' : 's'} of ${left} and first ${after} of ${right}`
}

/** Why a window was rejected before its primers were tried, or null. */
export function windowProblem(seq: string, k: number): string | null {
  if (isPalindrome(seq)) return 'palindromic'
  if (hasRun3(seq)) return 'a run of three identical bases'
  const gc = gcOf(seq)
  if (gc < 1 || gc > k - 1) return `${gc} of ${k} G/C`
  return null
}

/**
 * What a window across the junction costs in the ranking: more than any G/C deviation a usable window can have (at most 3 for overhangs of up to
 * 5 nt, where the limit is 1 to k-1 G/C), less than a window whose primers need a relaxed binding site (50).
 */
const STRADDLE_PENALTY = 6

export interface CandidateSet {
  candidates: WindowCandidate[]
  /** How many windows fell out, by reason (for the failure report). */
  rejected: Record<string, number>
}

export function junctionCandidates(
  target: string,
  left: Molecule,
  leftTemplate: string | Tpl,
  right: Molecule,
  rightTemplate: string | Tpl,
  geo: EnzymeGeometry,
  rules: CloningRules,
  /** The overhang the user chose for this junction: only windows that read exactly this are candidates. */
  pin?: string,
  /** Recognition sites of the other enzymes in the same tube: a tail that forms one of them is no candidate. */
  alsoAvoid: readonly string[] = [],
): CandidateSet {
  const n = target.length
  const k = geo.overhangLen
  const junction = mod(right.start, n)
  const rejected: Record<string, number> = {}
  const note = (r: string) => (rejected[r] = (rejected[r] ?? 0) + 1)
  const out: WindowCandidate[] = []
  // the target is read as upper-case bases, and so is a chosen overhang: its case says nothing (a pin written "tacc" is TACC)
  const wanted = pin?.toUpperCase()
  for (let d = -(k + rules.overhangReach); d <= rules.overhangReach; d++) {
    const start = mod(junction + d, n)
    const seq = circSlice(target, start, k)
    if (wanted && seq !== wanted) continue
    const bad = wanted ? null : windowProblem(seq, k)
    if (bad) {
      note(bad)
      continue
    }
    const fwd = forwardPrimer(target, right, rightTemplate, start, geo, rules, '', null, alsoAvoid)
    if (!fwd.ok) {
      note(`${right.name} primer: ${fwd.reason}`)
      continue
    }
    const rev = reversePrimer(target, left, leftTemplate, start, k, geo, rules, '', null, alsoAvoid)
    if (!rev.ok) {
      note(`${left.name} primer: ${rev.reason}`)
      continue
    }
    const gc = gcOf(seq)
    // best: the whole overhang inside ONE part (one primer carries all of it, as one primer carries a whole Gibson overlap), 2 of 4 G/C, close to
    // the junction, little native sequence carried in the tails. A window across the junction (some bases of each part) is the last choice among
    // the usable ones: it ranks behind every window that lies in one part, whatever its G/C.
    const relaxed = !!(fwd.primer.relaxedTo || rev.primer.relaxedTo || fwd.primer.notes?.length || rev.primer.notes?.length)
    const before = Math.max(0, Math.min(k, -d))
    const straddles = before > 0 && before < k
    const score = Math.abs(gc - k / 2) * 2 + Math.abs(d + k / 2) * 0.1 + (fwd.primer.tail.length + rev.primer.tail.length) * 0.02 + (straddles ? STRADDLE_PENALTY : 0) + (relaxed ? 50 : 0)
    out.push({ start, seq, gc, score, geo, forward: fwd.primer, reverse: rev.primer, where: describeWindow(start, k, junction, n, left.name, right.name), relaxed })
  }
  out.sort((a, b) => a.score - b.score)
  return { candidates: out, rejected }
}

/**
 * Two overhangs of one reaction that cannot be mistaken for one another: of equal length they are distinct and neither is the reverse
 * complement of the other at `distance` positions; of different lengths (two enzymes in one tube) no end of the shorter pairs on the longer.
 */
export function overhangsCompatible(a: string, b: string, distance: number): boolean {
  return !windowsClash(a, b, distance)
}

const windowsOverlap = (a: WindowCandidate, b: WindowCandidate, n: number) => mod(a.start - b.start, n) < b.seq.length || mod(b.start - a.start, n) < a.seq.length

/**
 * One candidate per junction such that every two overhangs are compatible and no two windows overlap; the lowest-scoring set
 * that exists (depth-first over the candidate lists, which are sorted best first). null when none exists.
 */
export function chooseWindows(sets: CandidateSet[], n: number, rules: CloningRules): WindowCandidate[] | null {
  const chosen: WindowCandidate[] = []
  let budget = 200_000
  const walk = (i: number): boolean => {
    if (i === sets.length) return true
    for (const c of sets[i].candidates) {
      if (--budget < 0) return false
      if (chosen.some((o) => !overhangsCompatible(o.seq, c.seq, rules.overhangDistance) || windowsOverlap(o, c, n))) continue
      chosen.push(c)
      if (walk(i + 1)) return true
      chosen.pop()
    }
    return false
  }
  return walk(0) ? chosen.slice() : null
}

export interface TubeInput {
  target: string
  molecules: Molecule[]
  /** What each molecule is amplified from (same order): the molecule's own sequence or a Tpl (a source plasmid, a first-step product). */
  templates: (string | Tpl)[]
  /** A ring: the last molecule joins the first. Otherwise a chain with plain outer primers. */
  closed: boolean
  /** A chain's outer primers may carry a tail (the overlap of a Gibson reaction that follows): per molecule, only the chain's two ends are used. */
  outer?: { left: string; right: string }[]
  /** Existing oligos for the outer ends of a chain (per molecule, only the chain's two ends are used). */
  fixedOuter?: { left?: string; right?: string; leftName?: string; rightName?: string }[]
  /** The overhang chosen for each junction (index = junction after molecule i), where there is one. */
  pins?: (string | undefined)[]
  geo: EnzymeGeometry
  /** One pot: the enzyme that cuts each junction (index = junction after molecule i). Without it every junction is cut by `geo`. */
  geos?: EnzymeGeometry[]
  /** One pot: the recognition sites of every enzyme in the tube (default: those of `geos`). */
  tubeSites?: string[]
  /** Candidate windows already worked out for an earlier assignment of enzymes to the same junctions, to be reused (keyed by junction, enzyme and chosen overhang). */
  cache?: Map<string, CandidateSet>
  /**
   * What names junction `i` of this tube in `cache`, where the cache is shared with other tubes (the arcs of the many groupings of one search): the junction
   * the same two parts make wherever they stand. Default: the place `i` in this tube, right for a cache that only this tube's family fills.
   */
  junctionId?: (i: number) => string
  rules: CloningRules
}

export interface TubeDesign {
  /** Per molecule: its forward and reverse primer. */
  primers: { molecule: Molecule; forward: PrimerDesign; reverse: PrimerDesign }[]
  /** Per junction (after molecule i; the last closes a ring): the chosen window, and every overhang a window of this junction can read, best first (what the user may choose instead). */
  junctions: { after: number; window: WindowCandidate; geo: EnzymeGeometry; alternatives: string[] }[]
}

export type TubeResult = { ok: true; design: TubeDesign } | { ok: false; reason: string; details: string[] }

export function designTube(input: TubeInput): TubeResult {
  const { target, molecules, templates, closed, geo, rules } = input
  const n = target.length
  const g = molecules.length
  const junctionCount = closed ? g : g - 1
  const sets: CandidateSet[] = []
  const alternatives: string[][] = []
  // one pot: each junction is cut by its own enzyme, and a tail must not form a site of any other enzyme of the tube
  const geoAt = (i: number) => input.geos?.[i] ?? geo
  const tubeSites = input.tubeSites ?? input.geos?.map((x) => x.site) ?? []
  const othersAt = (i: number) => [...new Set(tubeSites)].filter((s) => s !== geoAt(i).site)
  const candidatesAt = (i: number, pin: string | undefined): CandidateSet => {
    const key = `${input.junctionId?.(i) ?? i}|${geoAt(i).name}|${pin ?? ''}`
    const hit = input.cache?.get(key)
    if (hit) return hit
    const made = junctionCandidates(target, molecules[i], templates[i], molecules[(i + 1) % g], templates[(i + 1) % g], geoAt(i), rules, pin, othersAt(i))
    input.cache?.set(key, made)
    return made
  }
  for (let i = 0; i < junctionCount; i++) {
    sets.push(candidatesAt(i, input.pins?.[i]))
    // what the user may choose at this junction does not shrink to the one overhang already chosen
    alternatives.push((input.pins?.[i] ? candidatesAt(i, undefined) : sets[i]).candidates.map((c) => c.seq))
  }
  const details: string[] = []
  for (let i = 0; i < sets.length; i++) {
    if (!sets[i].candidates.length) {
      const why = Object.entries(sets[i].rejected).map(([r, c]) => `${c}x ${r}`).join('; ')
      const pin = input.pins?.[i]
      const where = `${molecules[i].name} | ${molecules[(i + 1) % g].name}`
      return {
        ok: false,
        reason: pin ? `the chosen overhang ${pin} cannot be used at the junction ${where} with ${geoAt(i).name}` : `no ${geoAt(i).overhangLen}-nt overhang is possible at the junction ${where} with ${geoAt(i).name}`,
        details: [why || (pin ? `${pin} does not occur within ${rules.overhangReach} nt of the junction` : '')].filter(Boolean),
      }
    }
    details.push(`${molecules[i].name} | ${molecules[(i + 1) % g].name}: ${sets[i].candidates.length} usable windows`)
  }
  const chosen = chooseWindows(sets, n, rules)
  if (!chosen) {
    const lengths = [...new Set(Array.from({ length: junctionCount }, (_, i) => geoAt(i).overhangLen))].sort((x, y) => x - y)
    const what = lengths.length > 1 ? `${lengths.join('-nt and ')}-nt overhangs that cannot pair with one another` : `${lengths[0]}-nt overhangs that differ from each other at ${rules.overhangDistance} positions`
    return { ok: false, reason: `the junctions of this reaction have no set of ${what}`, details }
  }
  const primers: TubeDesign['primers'] = []
  for (let i = 0; i < g; i++) {
    const m = molecules[i]
    const leftWindow = closed || i > 0 ? chosen[(i - 1 + junctionCount) % junctionCount] : null
    const rightWindow = closed || i < g - 1 ? chosen[i % junctionCount] : null
    let forward: PrimerDesign
    let reverse: PrimerDesign
    if (leftWindow) forward = leftWindow.forward
    else {
      const fixed = input.fixedOuter?.[i]?.left
      const plain = fixed ? fixedOuterPrimer(templates[i], fixed, 'forward', m.name, input.fixedOuter?.[i]?.leftName) : forwardPrimer(target, m, templates[i], null, null, rules, input.outer?.[i]?.left ?? '', geo.site)
      if (!plain.ok) return { ok: false, reason: `the outer primer at the start of ${m.name} cannot be designed: ${plain.reason}`, details }
      forward = plain.primer
    }
    if (rightWindow) reverse = rightWindow.reverse
    else {
      const fixed = input.fixedOuter?.[i]?.right
      const plain = fixed ? fixedOuterPrimer(templates[i], fixed, 'reverse', m.name, input.fixedOuter?.[i]?.rightName) : reversePrimer(target, m, templates[i], null, geo.overhangLen, null, rules, input.outer?.[i]?.right ?? '', geo.site)
      if (!plain.ok) return { ok: false, reason: `the outer primer at the end of ${m.name} cannot be designed: ${plain.reason}`, details }
      reverse = plain.primer
    }
    primers.push({ molecule: m, forward, reverse })
  }
  return { ok: true, design: { primers, junctions: chosen.map((window, i) => ({ after: i, window, geo: window.geo, alternatives: [...new Set(alternatives[i])] })) } }
}
