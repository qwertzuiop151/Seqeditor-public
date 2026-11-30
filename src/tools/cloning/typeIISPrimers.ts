// The primers of a Type IIS tube: the molecule a primer belongs to, the forward and the reverse primer of a molecule for an overhang window (clamp, recognition site, spacer, the native bases
// up to the annealing part, and the annealing part the lab's rules choose), and an oligo that exists already used as the outer primer of a chain.
import { revComp } from '../../util/dna'
import { circSlice } from '../../util/circular'
import { asTpl, fixedAnnealing, forwardAnnealing, positionOnCircle, reverseAnnealing, type Tpl } from './primerDesign'
import type { EnzymeGeometry } from './enzymeGeometry'
import type { CloningRules } from './cloningTypes'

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
  /** An oligo of an annealed duplex (no primer): how many bases at its 5' end are the overhang it presents (see DesignedPrimer.presents), and what it is made for. */
  presents?: number
  madeFor?: 'annealed'
}

/**
 * Where a global position lies relative to the molecule's start: inside the molecule 0 to length - 1, behind its end
 * length, length + 1 ..., before its start -1, -2 ... (the gap around the circle is shared half and half, so a long
 * molecule does not wrap onto its own start).
 */
const relIn = (g: number, m: Molecule, n: number) => positionOnCircle(g, m.start, m.length, n)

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
