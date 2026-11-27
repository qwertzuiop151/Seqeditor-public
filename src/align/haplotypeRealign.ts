// Realignment around indels the reads share, and insertion columns that are ALIGNED, not stacked.
//
// WHY (16.11.2026, pDK590): three reads crossed from the construct into the same foreign DNA
// after base 797, a fourth with a miscalled base (NNN, one base too many) did so after 798, and the
// same foreign stretch TTAATGTTAAT... stood in two column blocks hundreds of columns apart. Each read
// had been aligned to the construct ON ITS OWN; for the fourth read alone "after 798" is even the best
// explanation. That its tail is the same foreign DNA the other reads carry is only visible when the
// reads are compared with one another. "Fix at source": the reads must be placed against what the
// reads say, so that the columns follow.
//
// THE METHOD IS THE FIELD STANDARD for reference-guided read alignment (GATK IndelRealigner, ABRA):
//  1. EVENTS: every indel or deletion-insertion that at least two reads carry identically is a
//     candidate alternative haplotype (one read alone is a sequencing error as often as not).
//  2. REALIGN: every other read that reaches into an event's neighbourhood is aligned once more, with
//     the same aligner, against the haplotype (the construct with the event applied), and takes that
//     alignment when it explains the read clearly better (MIN_GAIN, under the strict evidence scores,
//     the analogue of the realigner's LOD threshold; a tie keeps the construct).
//  3. ALIGNED INSERTIONS: at a position where an event inserts bases, those bases become columns of
//     their own (the "augmented reference") and every read's inserted bases there are aligned to them,
//     instead of being stacked left-aligned, which matched the first base of one read's insertion with
//     the first base of the next whatever they were.
// Statistics, scores and identities stay relative to the CONSTRUCT: the haplotype is only where a read
// is placed.

import { alignAffine, ALL_ENDS_FREE, type AffineScores } from './semiGlobalAffine'

/** One indel the reads carry: after `g` construct bases, construct [g, q) is replaced by `ins`. */
export interface IndelEvent {
  g: number
  q: number
  ins: string
  /** reads carrying exactly this event */
  carriers: number[]
}

/** An event must be carried identically by this many reads to be a candidate haplotype. */
export const MIN_EVENT_SUPPORT = 2
/** A read takes the haplotype alignment only when it scores this much better (strict evidence scores). */
export const MIN_GAIN = 10
/** How close to an event's junctions a read must come to be realigned against it. */
export const EVENT_REACH = 30

/** A read's contiguous alignment: construct bases from `start` (0-based; on a circle it may run on
 *  past the end, i.e. across the origin), the read's bases opposite them. */
export interface Span {
  ref: string
  q: string
  start: number
}

/** First and last column where both rows carry a base (the covered region); [-1, -1] when none. */
export function coveredColumns(refRow: string, readRow: string): [number, number] {
  let a = 0
  while (a < refRow.length && (refRow[a] === '-' || readRow[a] === '-')) a++
  if (a === refRow.length) return [-1, -1]
  let b = refRow.length - 1
  while (refRow[b] === '-' || readRow[b] === '-') b--
  return [a, b]
}

/**
 * Every indel / deletion-insertion strictly inside the covered region of a span, at construct
 * positions (taken modulo n on a circle). A deletion that would run across the origin of a circle is
 * left out: the construct with it applied is no longer one string from position 0.
 */
export function eventsOfSpan(span: Span, n: number, circular: boolean): Array<{ g: number; q: number; ins: string }> {
  const { ref: refRow, q: readRow } = span
  const [a, b] = coveredColumns(refRow, readRow)
  const out: Array<{ g: number; q: number; ins: string }> = []
  if (a < 0) return out
  let g = span.start
  for (let c = 0; c < a; c++) if (refRow[c] !== '-') g++
  let c = a
  while (c <= b) {
    if (refRow[c] !== '-' && readRow[c] !== '-') { g++; c++; continue }
    const g0 = g
    let ins = ''
    while (c <= b && (refRow[c] === '-' || readRow[c] === '-')) {
      if (refRow[c] === '-') { if (readRow[c] !== '-') ins += readRow[c] }
      else g++
      c++
    }
    if (!ins && g === g0) continue
    const gm = circular ? ((g0 % n) + n) % n : g0
    const qm = gm + (g - g0)
    if (circular && qm > n) continue
    out.push({ g: gm, q: qm, ins })
  }
  return out
}

/** Events carried identically by at least MIN_EVENT_SUPPORT reads, most supported first. */
export function sharedEvents(spans: Array<Span | null>, n: number, circular: boolean): IndelEvent[] {
  const byKey = new Map<string, IndelEvent>()
  spans.forEach((sp, i) => {
    if (!sp) return
    for (const e of eventsOfSpan(sp, n, circular)) {
      const key = e.g + ':' + e.q + ':' + e.ins
      const ev = byKey.get(key)
      if (ev) { if (ev.carriers[ev.carriers.length - 1] !== i) ev.carriers.push(i) }
      else byKey.set(key, { ...e, carriers: [i] })
    }
  })
  return [...byKey.values()]
    .filter((e) => e.carriers.length >= MIN_EVENT_SUPPORT)
    .sort((x, y) => y.carriers.length - x.carriers.length || x.g - y.g || x.q - y.q || (x.ins < y.ins ? -1 : x.ins > y.ins ? 1 : 0))
}

/** The construct with the event applied. */
export function haplotypeOf(reference: string, e: IndelEvent): string {
  return reference.slice(0, e.g) + e.ins + reference.slice(e.q)
}

/** Does the span's covered region come within EVENT_REACH of either junction of the event? */
export function reachesEvent(span: Span, e: IndelEvent, n: number, circular: boolean): boolean {
  const [a, b] = coveredColumns(span.ref, span.q)
  if (a < 0) return false
  let pos = span.start, first = -1, last = -1
  for (let c = 0; c <= b; c++) {
    if (span.ref[c] === '-') continue
    if (c >= a && first < 0) first = pos
    last = pos
    pos++
  }
  if (first < 0) return false
  const shifts = circular ? [-n, 0, n, 2 * n] : [0]
  const near = (x: number) => shifts.some((s) => last >= x + s - EVENT_REACH && first <= x + s + EVENT_REACH)
  return near(e.g) || near(e.q)
}

/**
 * What of one read's alignment decides whether an event could change it: where the covered region
 * begins and ends, and every construct position at which read and construct differ (a mismatch, a
 * base missing in the read, bases the construct does not have). Positions count on from the span's
 * start, so on a circle they may run past the end like the span itself. Made ONCE per read.
 */
export interface SpanProfile {
  first: number
  last: number
  diffs: number[]
}

export function profileOfSpan(span: Span): SpanProfile | null {
  const [a, b] = coveredColumns(span.ref, span.q)
  if (a < 0) return null
  let pos = span.start
  let first = -1
  let last = -1
  const diffs: number[] = []
  for (let c = 0; c <= b; c++) {
    const r = span.ref[c]
    if (c >= a) {
      if (r !== '-' && first < 0) first = pos
      if (r.toUpperCase() !== span.q[c].toUpperCase() && (diffs.length === 0 || diffs[diffs.length - 1] !== pos)) diffs.push(pos)
    }
    if (r === '-') continue
    last = pos
    pos++
  }
  return first < 0 ? null : { first, last, diffs }
}

/**
 * Can aligning this read against the event's haplotype explain it better than the construct does?
 *
 * Only when the read's own alignment is NOT a clean match around the event: the haplotype differs
 * from the construct at the event and nowhere else, so a read that matches the construct base for
 * base right through the event's neighbourhood can only lose against it. That is nearly every pair
 * in a set of long reads: each whole-plasmid read reaches every event and carries a few. Realigning
 * all of them was reads x events complete alignments (20 reads and 30 shared one-base deletions:
 * 81 s where the first pass takes 3 s; whole-app review 22.11.2026), for no possible gain.
 *
 * A candidate remains: a read with a difference within EVENT_REACH of a junction (it may hold the
 * same event placed elsewhere, or as mismatches), and a read whose alignment begins or ends there
 * (the bases beyond it may be what the event inserts).
 */
export function eventCouldChange(p: SpanProfile, e: IndelEvent, n: number, circular: boolean): boolean {
  const shifts = circular ? [-n, 0, n, 2 * n] : [0]
  const junctions = e.q === e.g ? [e.g] : [e.g, e.q]
  for (const x of junctions) {
    for (const s of shifts) {
      const lo = x + s - EVENT_REACH
      const hi = x + s + EVENT_REACH
      if (p.last < lo || p.first > hi) continue // the read does not come near this junction (reachesEvent)
      if (p.first >= lo || p.last <= hi) return true // its alignment begins or ends in the neighbourhood
      // Sorted ascending: the first difference at or behind `lo` decides.
      let i = 0
      let j = p.diffs.length
      while (i < j) {
        const m = (i + j) >> 1
        if (p.diffs[m] < lo) i = m + 1
        else j = m
      }
      if (i < p.diffs.length && p.diffs[i] <= hi) return true
    }
  }
  return false
}

/**
 * Do two events lie on the same stretch of the construct (their junction-to-junction spans come
 * within EVENT_REACH of each other; on a circle also across the origin)?
 *
 * A read that CARRIES a shared event is already explained by a haplotype, exactly. Its gain from
 * another event is measured against the bare construct, where its own event costs its full length,
 * so a competing event on the same stretch "won" by nearly that length: two clones with deletions
 * [1000,2400) and [1003,2400), two reads each, and the reads of the second clone were redrawn with
 * the first clone's breakpoint plus three re-inserted bases (whole-app review 22.11.2026). Such a
 * read is not offered a competing event on the stretch its own event covers.
 */
export function eventsCompete(a: IndelEvent, b: IndelEvent, n: number, circular: boolean): boolean {
  const shifts = circular ? [-n, 0, n] : [0]
  return shifts.some((s) => a.g + s <= b.q + EVENT_REACH && b.g <= a.q + s + EVENT_REACH)
}

/** A haplotype position (0-based, modulo the haplotype's length) as a construct position. */
export function haplotypeToConstruct(h: number, e: IndelEvent): { kind: 'construct' | 'inserted'; c: number } {
  const L = e.ins.length
  if (h < e.g) return { kind: 'construct', c: h }
  if (h < e.g + L) return { kind: 'inserted', c: e.g }
  return { kind: 'construct', c: h - L + (e.q - e.g) }
}

/**
 * A span aligned against the haplotype, rewritten against the construct: read bases opposite the
 * event's inserted bases become an insertion before construct base g, and the replaced construct
 * stretch [g, q) a deletion where the span crosses the event. On a circle the span may run on past the
 * haplotype's end; it then runs on past the construct's end the same way. No read base is dropped or
 * reordered, so per-base metadata in column order stays valid.
 */
export function spanFromHaplotype(hap: Span, e: IndelEvent, reference: string, circular: boolean): Span {
  const n = reference.length
  const Hn = n - (e.q - e.g) + e.ins.length
  const r: string[] = [], q: string[] = []
  let start = -1
  let h = hap.start
  let prevSide: 'before' | 'inserted' | 'after' | null = null
  let prevLap = -1
  for (let c = 0; c < hap.ref.length; c++) {
    const hr = hap.ref[c], hq = hap.q[c]
    if (hr === '-') { if (hq !== '-') { r.push('-'); q.push(hq) } continue }
    const lap = circular ? Math.floor(h / Hn) : 0
    const hm = circular ? h - lap * Hn : h
    const m = haplotypeToConstruct(hm, e)
    const side = m.kind === 'inserted' ? 'inserted' : hm < e.g ? 'before' : 'after'
    if (side === 'after' && prevLap === lap && (prevSide === 'before' || prevSide === 'inserted')) {
      // the span crosses the event: the replaced construct stretch is a deletion
      if (start < 0) start = e.g + lap * n
      for (let k = e.g; k < e.q; k++) { r.push(reference[k]); q.push('-') }
    }
    if (side === 'inserted') { if (hq !== '-') { r.push('-'); q.push(hq) } }
    else {
      if (start < 0) start = m.c + lap * n
      r.push(hr); q.push(hq)
    }
    prevSide = side
    prevLap = lap
    h++
  }
  if (start < 0) start = e.g // the span lies wholly inside the inserted bases
  if (circular) start = ((start % n) + n) % n
  return { ref: r.join(''), q: q.join(''), start }
}

/** A 1-based haplotype position (as segments and alternatives report them) as a 1-based construct position. */
export function haplotypePositionToConstruct(p1: number, e: IndelEvent, n: number): number {
  const c = haplotypeToConstruct(p1 - 1, e).c
  return Math.min(n, Math.max(1, c + 1))
}

/**
 * The augmented reference: the construct with each backbone insertion spliced in as columns of its
 * own (`virtual`), and every read's pairwise alignment rewritten against it. A read's inserted bases
 * at a backbone position are aligned to the backbone (semi-global, both ends free) instead of being
 * stacked; a read without an insertion there has gaps opposite it. Read bases keep their order.
 */
export function toAugmented(
  reference: string,
  pairs: [string, string][],
  backbones: Map<number, string>,
  sc: AffineScores,
): { augmented: string; virtual: Uint8Array; pairs: [string, string][] } {
  const n = reference.length
  let augmented = ''
  const virt: number[] = []
  for (let g = 0; g <= n; g++) {
    const bb = backbones.get(g)
    if (bb) { augmented += bb; for (let k = 0; k < bb.length; k++) virt.push(1) }
    if (g < n) { augmented += reference[g]; virt.push(0) }
  }
  const virtual = Uint8Array.from(virt)

  const outPairs = pairs.map(([refRow, readRow]) => {
    const r: string[] = [], q: string[] = []
    let g = 0
    let c = 0
    const L = refRow.length
    while (c <= L) {
      // the insertion run (construct gap columns) standing before construct base g
      let x = ''
      while (c < L && refRow[c] === '-') { x += readRow[c]; c++ }
      const bb = backbones.get(g)
      if (bb) {
        const xb = x.replace(/-/g, '')
        if (xb === bb) for (const ch of bb) { r.push(ch); q.push(ch) }
        else if (!xb) for (const ch of bb) { r.push(ch); q.push('-') }
        else {
          const al = alignAffine(bb, xb, sc, ALL_ENDS_FREE)
          for (let k = 0; k < al.refAligned.length; k++) {
            const a = al.refAligned[k], b = al.queryAligned[k]
            if (a === '-' && b === '-') continue
            r.push(a); q.push(b)
          }
        }
      } else for (const ch of x) { r.push('-'); q.push(ch) }
      if (c >= L) break
      r.push(refRow[c]); q.push(readRow[c])
      g++
      c++
    }
    return [r.join(''), q.join('')] as [string, string]
  })
  return { augmented, virtual, pairs: outPairs }
}

/** A merged augmented-reference row with every backbone column shown as a construct gap. */
export function augmentedRowToConstruct(row: string, virtual: Uint8Array): string {
  const out: string[] = []
  let a = 0
  for (const ch of row) {
    if (ch === '-') { out.push('-'); continue }
    out.push(virtual[a] ? '-' : ch)
    a++
  }
  return out.join('')
}
