// One primer: a template-binding 3' part chosen against the lab's rules, behind a 5' tail. The tail is whatever the
// reaction needs in front of the annealing part: for Type IIS a clamp, the recognition site, a spacer and the overhang
// (native bases of the construct); for Gibson the overlap bases. The planners decide the tail; this file decides how
// long the annealing part has to be.
//
// The annealing part grows from `minAnnealLen` until every rule holds (the lab's own fix for a failing clamp is to
// extend the annealing part into a G/C-bearing stretch, never to move the junction): it carries at least `minAnnealGc`
// G/C, its last five nt at least `clampGc`, its 3' end is unique on the template, and the oligo stays within the limit.
// Where no length passes only because the 3' end is not unique, a second pass accepts a longer shared 3' stretch (up to
// `relaxedOffTargetRun`) and says so (`relaxedTo`): the primer is labelled, not refused. The G/C rules are of the same kind (they
// choose between candidates, they do not condemn a primer, and a primer that fails them is not thereby predicted to fail at the
// bench): with `allowRuleMisses` a part for which no length passes them takes the candidate that misses them least and says which
// rule it misses (`notes`). So is the uniqueness itself: with `allowSharedEnds` (the last attempt of planCloning), where the part lies in a
// repeat of its template (a part of a mitogenome) and no length has a unique 3' end at all, the best candidate by the G/C rules is taken and
// says how many sites its 3' end matches (`notes`; issues #243 and #240, a project rule). A unique 3' end is always taken where one exists.
import { primerTm } from '../../seqview/primerTm'
import { standardMeltingTemperature } from './standardMeltingTemperature'
import { revComp } from '../../util/dna'
import { siteCount } from './pcrSim'
import type { CloningRules } from './cloningTypes'
import { mod } from '../../util/circular'
import { gcCount } from '../../util/dna'

/**
 * What a primer anneals to: the molecule the PCR runs on, which is the part itself or a larger molecule that carries it (the
 * source plasmid, a first-step product). `offset` is where the part's first base lies in `seq`, `length` its length; positions
 * handed to the annealing functions are relative to the part.
 */
export interface Tpl {
  seq: string
  circular: boolean
  offset: number
  length: number
  /**
   * A molecule with short parts carried in its primers is longer than what its template holds: the bases before `lo` and from `hi` on
   * are carried (they are in the primer's tail, not on the template), and an annealing part may only be read between the two.
   * Without them the whole part is template.
   */
  lo?: number
  hi?: number
}

/**
 * Where a template position lies relative to the part: 0 is the part's first base, the part runs to length - 1. On a circular template the rest of the circle is shared half and half
 * before and behind the part, so a part longer than half the template does not wrap onto its own start. Read by the oligos of the lab's tables that are matched at a part's ends
 * (existingOligos.ts) and by the use of such an oligo as a primer (`fixedAnnealing`): one definition of the place an oligo's footprint lies in.
 */
export function positionInPart(t: Pick<Tpl, 'seq' | 'circular' | 'offset' | 'length'>): (x: number) => number {
  return (x) => (t.circular ? positionOnCircle(x, t.offset, t.length, t.seq.length) : x - t.offset)
}

/**
 * Where the position `x` of a circle of `size` bases lies relative to a stretch of it that starts at `start` and is `length` long: 0 is the first base of the stretch, the stretch runs to
 * length - 1, the bases behind it are length, length + 1 ..., the ones before it -1, -2 ... The rest of the circle is shared half and half between behind and before, so that a long stretch
 * does not wrap onto its own start. The design of the windows of a junction (typeIISPrimers.ts) reads a molecule of the construct the same way.
 */
export function positionOnCircle(x: number, start: number, length: number, size: number): number {
  const r = mod(x - start, size)
  return r > length + Math.floor((size - length) / 2) ? r - size : r
}

/** How far from the part's end the footprint of an existing oligo may lie (a cassette whose template carries a bit of the neighbour). */
export const OLIGO_REACH = 300

/** A part that is its own template. */
export const plainTpl = (s: string): Tpl => ({ seq: s, circular: false, offset: 0, length: s.length })
export const asTpl = (t: string | Tpl): Tpl => (typeof t === 'string' ? plainTpl(t) : t)

/** `n` bases of the template starting at part position `from` (the part's first base is 0), or null when they do not exist. */
export function tplSlice(t: Tpl, from: number, n: number): string | null {
  const start = t.offset + from
  if (n < 0) return null
  if (t.circular) {
    if (n > t.seq.length) return null
    const s = mod(start, t.seq.length)
    return s + n <= t.seq.length ? t.seq.slice(s, s + n) : t.seq.slice(s) + t.seq.slice(0, s + n - t.seq.length)
  }
  return start >= 0 && start + n <= t.seq.length ? t.seq.slice(start, start + n) : null
}

export interface AnnealingChoice {
  annealing: string
  annealingGc: number
  clampGc: number
  tm: number | null
  /** Set when the 3' end matches another site of the template over more than `maxOffTargetRun` nt: the longest stretch tolerated. */
  relaxedTo?: number
  /** The G/C rules this part misses (only with `allowRuleMisses`), in words. */
  notes?: string[]
}

type AnnealingResult = { ok: true; choice: AnnealingChoice } | { ok: false; reason: string }

/** The most sites counted for the label of a 3' end that is not unique: a repeat family holds hundreds of copies, and counting them all took seconds per primer (pcrSim.siteCount). */
export const SHARED_SITES_COUNTED = 50

/** The G/C rules an annealing part misses, in words (empty where it meets them). */
function ruleMissNotes(gc: number, clamp: number, rules: CloningRules): string[] {
  const notes: string[] = []
  if (gc < rules.minAnnealGc) notes.push(`the annealing part carries ${gc} G/C (minimum ${rules.minAnnealGc})`)
  if (clamp < rules.clampGc) notes.push(`the last five nt carry ${clamp} G/C (minimum ${rules.clampGc})`)
  return notes
}

/** The label of a primer whose 3' end is not unique: how many sites of the template (both strands, the intended one included) the last `k` nt match. */
const sharedEndNote = (sites: number, k: number): string => `its 3′ end matches ${sites >= SHARED_SITES_COUNTED ? 'at least ' : ''}${sites} sites of the template (last ${k} nt, both strands)`

/**
 * `read(n)` returns the candidate annealing part of length n as the primer carries it (5' to 3'), or null when the template
 * has no more bases in that direction. `tailLen` is the length of everything in front of it.
 */
export function chooseAnnealing(
  template: Tpl,
  read: (n: number) => string | null,
  tailLen: number,
  rules: CloningRules,
): AnnealingResult {
  let sawAny = false
  // a tail that leaves no room for the shortest annealing part is a refusal of its own (the loop below never runs for it), whatever the template holds
  let reason =
    tailLen + rules.minAnnealLen > rules.maxPrimerLen
      ? `the tail of ${tailLen} nt leaves no room for an annealing part of ${rules.minAnnealLen} nt within the oligo limit of ${rules.maxPrimerLen} nt`
      : 'the template is shorter than the shortest annealing part'
  const reasons = { gc: false, clamp: false, unique: false }
  const relaxed = rules.relaxedOffTargetRun > rules.maxOffTargetRun ? rules.relaxedOffTargetRun : 0
  // the first length that passes everything but uniqueness when the strict pass finds nothing
  let relaxedChoice: AnnealingChoice | null = null
  // lengths that miss a G/C rule, kept for the pass that accepts a miss
  const misses: { ann: string; gc: number; clamp: number; deficit: number }[] = []
  // lengths that carry too few G/C but whose last five nt pass and that melt as high as the standard annealing part (A/T-rich template: the same hold with a longer part, a project rule); tried when no length passes the G/C count
  const byTm: { ann: string; gc: number; clamp: number }[] = []
  const tmStandard = standardMeltingTemperature(rules.minAnnealLen, rules.minAnnealGc)
  // lengths that pass the G/C rules and whose 3' end is not unique, kept for the last resort of the pass that accepts a miss
  const shared: { ann: string; gc: number; clamp: number; deficit: number }[] = []
  for (let n = rules.minAnnealLen; tailLen + n <= rules.maxPrimerLen; n++) {
    const ann = read(n)
    if (ann === null) break
    sawAny = true
    const gc = gcCount(ann)
    const clamp = gcCount(ann.slice(-5))
    if (gc < rules.minAnnealGc || clamp < rules.clampGc) {
      if (gc < rules.minAnnealGc) reasons.gc = true
      if (clamp < rules.clampGc) reasons.clamp = true
      if (gc < rules.minAnnealGc && clamp >= rules.clampGc && (primerTm(ann) ?? -Infinity) >= tmStandard) byTm.push({ ann, gc, clamp })
      if (rules.allowRuleMisses) misses.push({ ann, gc, clamp, deficit: Math.max(0, rules.minAnnealGc - gc) + Math.max(0, rules.clampGc - clamp) })
      continue
    }
    if (siteCount(template.seq, template.circular, ann, rules.maxOffTargetRun + 1, 2) !== 1) {
      reasons.unique = true
      if (rules.allowSharedEnds) shared.push({ ann, gc, clamp, deficit: 0 })
      if (relaxed && !relaxedChoice && siteCount(template.seq, template.circular, ann, relaxed + 1, 2) === 1) {
        relaxedChoice = { annealing: ann, annealingGc: gc, clampGc: clamp, tm: primerTm(ann), relaxedTo: relaxed }
      }
      continue
    }
    return { ok: true, choice: { annealing: ann, annealingGc: gc, clampGc: clamp, tm: primerTm(ann) } }
  }
  // no length has the G/C: one that melts as high as the standard part is as good, and its 3' end must be unique all the same
  for (const c of byTm) {
    if (siteCount(template.seq, template.circular, c.ann, rules.maxOffTargetRun + 1, 2) !== 1) {
      reasons.unique = true
      continue
    }
    return { ok: true, choice: { annealing: c.ann, annealingGc: c.gc, clampGc: c.clamp, tm: primerTm(c.ann) } }
  }
  if (relaxedChoice) return { ok: true, choice: relaxedChoice }
  if (misses.length) {
    // fewest missing G/C first (the shorter part on a tie); the 3' end must still be unique, that is not a preference
    // (every candidate is looked at, in that order: where all of them miss alike, as in an A/T-only stretch, the first unique 3' end can rank anywhere)
    misses.sort((a, b) => a.deficit - b.deficit || a.ann.length - b.ann.length)
    for (const m of misses) {
      if (siteCount(template.seq, template.circular, m.ann, rules.maxOffTargetRun + 1, 2) !== 1) {
        reasons.unique = true
        continue
      }
      return { ok: true, choice: { annealing: m.ann, annealingGc: m.gc, clampGc: m.clamp, tm: primerTm(m.ann), notes: ruleMissNotes(m.gc, m.clamp, rules) } }
    }
  }
  if (rules.allowSharedEnds) {
    // No candidate has a unique 3' end: the part lies in a repeat of its template, and every primer at its ends binds at every copy (a part of a mitogenome, issues #243 and #240). The uniqueness is a rule of
    // the lab like the G/C rules, so in the last attempt of the planner it is a label too: the candidate that misses the G/C rules least is taken (a candidate that meets them first, the shortest
    // on a tie; one that misses them only where `allowRuleMisses` is on), and the primer says how many sites its 3' end matches. A candidate with an ambiguity code has no site at all and is no candidate
    // (the reason of the refusal then stays "not unique", and the caller names the base).
    const k = rules.maxOffTargetRun + 1
    for (const c of [...shared, ...misses]) {
      const sites = siteCount(template.seq, template.circular, c.ann, k, SHARED_SITES_COUNTED)
      if (sites < 2) continue
      return { ok: true, choice: { annealing: c.ann, annealingGc: c.gc, clampGc: c.clamp, tm: primerTm(c.ann), notes: [...ruleMissNotes(c.gc, c.clamp, rules), sharedEndNote(sites, k)] } }
    }
  }
  if (sawAny) {
    const parts: string[] = []
    // where the G/C rules are labels (the second pass), a candidate that misses them is no refusal: only what is still in the way is named
    if (reasons.gc && !rules.allowRuleMisses) parts.push(`fewer than ${rules.minAnnealGc} G/C, and none melts at ${Math.round(tmStandard)} °C like the standard part`)
    if (reasons.clamp && !rules.allowRuleMisses) parts.push(`fewer than ${rules.clampGc} G/C in the last five nt`)
    if (reasons.unique) parts.push('its 3′ end is not unique on the template')
    reason = `no annealing part of ${rules.minAnnealLen} to ${rules.maxPrimerLen - tailLen} nt passes (${parts.join('; ') || 'too long with the tail'})`
  }
  return { ok: false, reason }
}

// WHAT AN ANNEALING PART IS, KEPT FOR AS LONG AS ITS INPUTS ARE THE SAME. Choosing one reads up to a hundred candidate lengths (every G/C rule, a
// uniqueness check on the whole template) and a plan asks for the same one again and again: every grouping of a search puts the same parts, or
// the same arcs of them, next to each other, and every change in the window plans the unchanged parts once more. The answer is a pure function of
// the template (its bases, circularity, offset, length and carried limits), the place, the length of the tail in front and the rules, so it is
// kept under exactly those (the bases as the outer key: a string that was hashed once is found again at once). Measured 24.11.2026: 80 % of the
// 13 s a search over the groupings of ten AT-rich parts took went into choosing the same annealing parts over and over.
const ANNEALING_MEMO_MAX_BASES = 20_000_000
const annealingMemo = new Map<string, Map<string, AnnealingResult>>()
let annealingMemoBases = 0
let annealingMade = 0
let annealingServed = 0
/** The rules as one short word: every rule of a set, read at the ask (a caller may change one between two asks), told apart from every other set. */
const rulesWords = new Map<string, number>()
const rulesWord = (rules: CloningRules): number => {
  const json = JSON.stringify(rules)
  let word = rulesWords.get(json)
  if (word === undefined) {
    word = rulesWords.size
    rulesWords.set(json, word)
  }
  return word
}
/** An answer nobody can change afterwards: it is handed to every caller that asks the same thing. */
const frozen = (r: AnnealingResult): AnnealingResult => {
  if (r.ok) Object.freeze(r.choice.notes)
  Object.freeze(r.ok ? r.choice : r)
  return Object.freeze(r)
}
function annealingFor(direction: 'f' | 'r', t: Tpl, at: number, tailLen: number, rules: CloningRules, choose: () => AnnealingResult): AnnealingResult {
  let answers = annealingMemo.get(t.seq)
  if (!answers) {
    // the oldest templates make room (a source of a megabase is one entry, the arcs of a search are many small ones)
    for (const old of annealingMemo.keys()) {
      if (annealingMemoBases + t.seq.length <= ANNEALING_MEMO_MAX_BASES) break
      annealingMemoBases -= old.length
      annealingMemo.delete(old)
    }
    answers = new Map()
    annealingMemo.set(t.seq, answers)
    annealingMemoBases += t.seq.length
  }
  const key = `${direction}|${t.circular ? 1 : 0}|${t.offset}|${t.length}|${t.lo ?? ''}|${t.hi ?? ''}|${at}|${tailLen}|${rulesWord(rules)}`
  let answer = answers.get(key)
  if (answer) {
    annealingServed++
  } else {
    annealingMade++
    answer = frozen(choose())
    answers.set(key, answer)
  }
  return answer
}
/** How many annealing parts have been chosen so far, and how many asks were answered from what was kept (tests count work, not time). */
export const annealingWork = () => ({ made: annealingMade, served: annealingServed })
/** Test hook: forget every kept answer. */
export function forgetAnnealingAnswers() {
  annealingMemo.clear()
  annealingMemoBases = 0
}

/** Forward annealing part starting at `from` (part position) on `template`. */
export function forwardAnnealing(template: string | Tpl, from: number, tailLen: number, rules: CloningRules): AnnealingResult {
  const t = asTpl(template)
  const lo = t.lo ?? 0
  const hi = t.hi ?? t.length
  return annealingFor('f', t, from, tailLen, rules, () => chooseAnnealing(t, (n) => (from >= lo && from + n <= hi ? tplSlice(t, from, n) : null), tailLen, rules))
}

/** Reverse annealing part ending at `to` (part position, exclusive) on `template`, as the reverse primer carries it. */
export function reverseAnnealing(template: string | Tpl, to: number, tailLen: number, rules: CloningRules): AnnealingResult {
  const t = asTpl(template)
  const lo = t.lo ?? 0
  const hi = t.hi ?? t.length
  return annealingFor('r', t, to, tailLen, rules, () =>
    chooseAnnealing(
      t,
      (n) => {
        if (to > hi || to - n < lo) return null
        const s = tplSlice(t, to - n, n)
        return s === null ? null : revComp(s)
      },
      tailLen,
      rules,
    ),
  )
}

/**
 * An existing oligo used as it is, found on the template: the longest 3' stretch of the oligo that matches the template where the
 * oligo can start the part (forward: its footprint begins at or before the part's first base; reverse: it reaches the part's last
 * base or beyond), the rest of the oligo is its tail. The footprint may also lie next to the part, outside it, when the template
 * continues there (a cassette whose template carries the neighbour's end). Nothing is judged: the rules are for new primers, an
 * oligo that exists is measured (the simulation says what it makes).
 */
export function fixedAnnealing(template: string | Tpl, oligo: string, direction: 'forward' | 'reverse', minMatch = 12): { annealing: string; tail: string; annealingGc: number; clampGc: number; tm: number | null } | null {
  const t = asTpl(template)
  const o = oligo.toUpperCase()
  const seq = t.seq
  const N = seq.length
  if (!N || o.length < minMatch) return null
  // position relative to the part's first base: inside the part 0 to length - 1
  const rel = positionInPart(t)
  const comp: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }
  let best: { n: number; dist: number } | null = null
  for (let x = 0; x < N; x++) {
    let n = 0
    if (direction === 'forward') {
      // the oligo's last base at template position x, matching leftwards
      while (n < o.length) {
        const idx = x - n
        if (!t.circular && idx < 0) break
        if (seq[mod(idx, N)] !== o[o.length - 1 - n]) break
        n++
      }
      if (n < minMatch) continue
      const start = rel(x - n + 1)
      if (start > 0 || rel(x) < -OLIGO_REACH) continue // the footprint must begin at or before the part's first base
      const dist = Math.abs(rel(x) + 1)
      if (!best || n > best.n || (n === best.n && dist < best.dist)) best = { n, dist }
    } else {
      // the oligo's last base pairs with the template base at x; its footprint runs rightwards from x
      while (n < o.length) {
        const idx = x + n
        if (!t.circular && idx >= N) break
        if (comp[seq[mod(idx, N)]] !== o[o.length - 1 - n]) break
        n++
      }
      if (n < minMatch) continue
      // the end is counted from the START of the footprint, not placed on its own: placed on its own, an end more than half of the gap behind the part's last base is
      // taken for one before the part's first (cui2-06: a 35 nt oligo on a part that leaves 40 bases of its circle out was refused from 22 bases into the gap on)
      const end = rel(x) + n - 1
      if (end < t.length - 1 || rel(x) > t.length + OLIGO_REACH) continue // the footprint must reach the part's last base
      const dist = Math.abs(rel(x) - t.length)
      if (!best || n > best.n || (n === best.n && dist < best.dist)) best = { n, dist }
    }
  }
  if (!best) return null
  const annealing = o.slice(o.length - best.n)
  return { annealing, tail: o.slice(0, o.length - best.n), annealingGc: gcCount(annealing), clampGc: gcCount(annealing.slice(-5)), tm: primerTm(annealing) }
}
