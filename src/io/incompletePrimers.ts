// issue #54 — find primer annotations that have become INCOMPLETE. When a feature is swapped out and a
// shorter one dropped in, OVE shortens any primer that overlapped the removed bases, so the primer
// annotation now covers only a FRAGMENT of the oligo it was made from. This compares each primer's
// CURRENT sequence on the construct against an oligo table and flags the ones that are a proper
// fragment of a known oligo (or name-match a known oligo but no longer equal it) — so they can be
// removed. Pure + deterministic (no store) so it is unit-testable; reuses the issue #36 oligo model.
import type { Oligo } from './oligoMatch'
// Shared base cleaning + IUPAC reverse complement (src/util/dna.ts) — this file had its own
// ACGT-only copies, which disagreed with the other four (2026-07-25 review §15.1).
import { cleanBases, revComp } from '../util/dna'
import { selectedBases } from '../util/rangeGeometry'
import { isPrimerAnnotation } from '../map/annotations'

export interface PrimerLike {
  id: string
  name?: string
  start: number // 0-based inclusive, top-strand coords
  end: number // 0-based inclusive; end < start = origin-spanning
  forward?: boolean
  strand?: number
  /** The GenBank type word (`PCR_primer`, `primer_bind`, `misc_feature`, `CDS` …). */
  type?: string
  /** OVE's bucket-derived kind ('primer' | 'feature'). */
  kind?: string
  /** Which sequenceData bucket this annotation lives in — a removal has to hit the right one. */
  bucket?: PrimerBucket
}

/** issue #92: primers live in TWO buckets. `primer_bind` parses into `.primers`; `PCR_primer` — the
 *  type we write and the one SeqBuilder/SnapGene use — stays in `.features`. A cleanup that reads
 *  only `.primers` is blind to every primer in a saved-and-reopened file, which is exactly why
 *  "Remove incomplete" looked like it only worked on primers this session had annotated. */
export type PrimerBucket = 'primers' | 'features'

export interface IncompletePrimer {
  id: string
  name: string
  currentLen: number // bases the primer currently covers
  oligoLen: number // full length of the oligo it is a fragment of
  oligoName: string // the oligo it matches (by name or as a fragment)
  bucket: PrimerBucket
}

const norm = cleanBases

/**
 * issue #92 — EVERY annotation on the construct, from both buckets, tagged with the bucket it came
 * from. NOT filtered by type on purpose (2026-08-03: partial primers can be removed by
 * matching the names in the oligo table against the feature names).
 *
 * The type word is a poor gate for this question and was only ever a gate because the code made it
 * one. A primer reaches a construct as `primer_bind` (SnapGene), as `PCR_primer` (this app and
 * SeqBuilder) or as a plain `misc_feature` — and the three land in different buckets and match
 * different predicates. The question "is this annotation a truncated version of an oligo I own",
 * however, is answered by the NAME and the LENGTH, both of which are present regardless of type.
 * `findIncompletePrimers` applies the type only where it still carries information: the weaker
 * sequence-containment fallback (see there).
 */
export function collectAnnotations(seqData: {
  primers?: Record<string, unknown> | unknown[]
  features?: Record<string, unknown> | unknown[]
} | null | undefined): PrimerLike[] {
  if (!seqData) return []
  const asList = (coll: unknown): Record<string, unknown>[] =>
    Array.isArray(coll) ? (coll as Record<string, unknown>[]) : Object.values((coll ?? {}) as Record<string, Record<string, unknown>>)
  const out: PrimerLike[] = []
  for (const raw of asList(seqData.primers)) {
    out.push({ ...(raw as unknown as PrimerLike), kind: 'primer', bucket: 'primers' })
  }
  for (const raw of asList(seqData.features)) {
    out.push({ ...(raw as unknown as PrimerLike), kind: 'feature', bucket: 'features' })
  }
  return out.filter((p) => typeof p.id === 'string' && typeof p.start === 'number' && typeof p.end === 'number')
}

/** A primer's CURRENT sequence read 5'→3' on its own strand (so it lines up with a 5'→3' oligo). */
export function primerSequence(construct: string, circular: boolean, p: PrimerLike): string {
  // One origin-aware helper — but only a CIRCULAR construct can carry a wrapped
  // primer. On a linear one `end < start` is not a range at all, and reading it as tail+head would
  // invent an oligo that spans a break in the molecule, so that case stays empty.
  const wrapped = p.end < p.start
  let top = wrapped && !circular ? '' : selectedBases(construct, p)
  top = norm(top)
  const reverse = p.forward === false || p.strand === -1
  return reverse ? revComp(top) : top
}

/**
 * Flag annotations that are an INCOMPLETE version of a known oligo. Left alone if the current
 * sequence exactly equals a full oligo (complete) or matches no oligo at all (not from this table —
 * not ours to touch). Flagged when it is a PROPER fragment of a full oligo.
 *
 * TWO RULES, and they are deliberately not equally permissive:
 *  1. **By NAME — any annotation type.** If it is called like an oligo in the table and covers fewer
 *     bases than that oligo has, it is a fragment of it. This is the rule asked for
 *     (2026-08-03) and it is the strong one: the name is evidence the user put there. The GenBank
 *     type word is NOT consulted, because a primer legitimately arrives as `primer_bind`,
 *     `PCR_primer` or a plain `misc_feature` depending on which program wrote the file, and the
 *     question does not depend on that.
 *  2. **By sequence containment — declared primers only.** With no name match, the only remaining
 *     evidence is "these bases occur inside some oligo", and that is weak: a short annotation can
 *     sit inside a 25-mer by coincidence. Restricted to annotations that SAY they are primers
 *     (shared `isPrimerAnnotation`), where the type word does carry information. Otherwise a
 *     12 bp `misc_feature` that has nothing to do with any oligo would be offered for deletion.
 */
export function findIncompletePrimers(
  construct: string,
  circular: boolean,
  primers: PrimerLike[],
  oligos: Oligo[],
): IncompletePrimer[] {
  const normO = oligos.map((o) => ({ name: o.name, seq: norm(o.sequence) })).filter((o) => o.seq.length > 0)
  if (normO.length === 0 || !construct) return []
  const fullSet = new Set(normO.map((o) => o.seq))
  // Names are matched case- and whitespace-insensitively: an oligo table and a map label routinely
  // disagree on those and nothing else.
  const nameKey = (s: string) => s.trim().toLowerCase()
  const byName = new Map<string, { name: string; seq: string }>()
  for (const o of normO) if (!byName.has(nameKey(o.name))) byName.set(nameKey(o.name), o)

  const out: IncompletePrimer[] = []
  for (const p of primers) {
    const cur = primerSequence(construct, circular, p)
    if (cur.length < 1) continue
    if (fullSet.has(cur)) continue // exactly a full oligo → complete

    // A project rule: the name says which oligo this is meant to be.
    const named = p.name ? byName.get(nameKey(p.name)) : undefined
    if (named) {
      if (cur === named.seq) continue // complete
      if (named.seq.length > cur.length && named.seq.includes(cur)) {
        out.push({ id: p.id, name: p.name ?? '', currentLen: cur.length, oligoLen: named.seq.length, oligoName: named.name, bucket: p.bucket ?? 'primers' })
        continue
      }
    }
    // A project rule: no name match — containment alone, and only for something that declares itself a primer.
    if (!isPrimerAnnotation({ kind: p.kind, type: p.type })) continue
    const parent = normO.find((o) => o.seq.length > cur.length && o.seq.includes(cur))
    if (parent) {
      out.push({ id: p.id, name: p.name ?? '(unnamed)', currentLen: cur.length, oligoLen: parent.seq.length, oligoName: parent.name, bucket: p.bucket ?? 'primers' })
    }
  }
  return out
}
