// Issue #88 — a feature is drawn with one arrowhead, with two, or with none.
//
// 2026-07-31: "add 3rd option for orientation: no orientation: no arrow, only a rectangle
// on both ends", and when asked, all three, matching SnapGene, which offers uni-, bi- and
// non-directional. The example is the `atp6 flanking sequence` in
// pDC129_insertmap_left_flanking_sequence: a region with no direction to speak of, which we drew
// with an arrow anyway.
//
// It is NOT an app-only display preference. `/direction` is an official INSDC qualifier with the
// controlled vocabulary LEFT / RIGHT / BOTH, it occurs 51 times in the GenBank files on this
// machine, and SnapGene mirrors the same vocabulary into its note (`color: #ff8080; direction:
// LEFT`, 218 occurrences). The information is already in the files; until 2026-07-31 we discarded
// it on save.
//
// THE DEFAULT IS `uni`, and that matters: most features in a normal GenBank record carry no
// /direction at all and are drawn, by universal convention, as an arrow along their strand.
// Treating "absent" as "no direction" would strip the arrowhead off every feature of every NCBI
// file — the opposite of what was asked for.

export type Directionality = 'none' | 'uni' | 'bi'

/** What the file says, in the INSDC vocabulary plus the one extension we write ourselves. */
const FROM_QUALIFIER: Record<string, Directionality> = {
  LEFT: 'uni',
  RIGHT: 'uni',
  BOTH: 'bi',
  NONE: 'none',
}

function readValue(raw: unknown): Directionality | null {
  const value = String(Array.isArray(raw) ? raw[0] : raw ?? '').trim().toUpperCase()
  return FROM_QUALIFIER[value] ?? null
}

/**
 * The directionality of an annotation, from its own qualifiers. Checked in the order a file can
 * state it:
 *   0. `arrowheadType`             — where the parser puts BOTH / NONE (and deletes the note)
 *   1. `/direction=...`            — the INSDC qualifier (restoreDroppedQualifiers keeps it now)
 *   2. `direction: ...` in a note  — SnapGene's convention
 *   3. nothing                     — `uni`, the universal default (see the header)
 */
export function directionalityOf(
  a: { notes?: Record<string, unknown>; arrowheadType?: unknown } | null | undefined,
): Directionality {
  // FIRST, because the parser moves it there: bio-parsers converts /direction=BOTH|NONE into
  // `arrowheadType` and DELETES the note. (LEFT/RIGHT become `undefined` — which is exactly why
  // /direction was being lost on save until restoreDroppedQualifiers put the note back.)
  const arrowhead = String(a?.arrowheadType ?? '').toUpperCase()
  if (arrowhead === 'BOTH') return 'bi'
  if (arrowhead === 'NONE') return 'none'
  const notes = a?.notes
  if (!notes) return 'uni'
  const direct = readValue(notes.direction)
  if (direct) return direct
  const noteValues = Array.isArray(notes.note) ? notes.note : notes.note ? [notes.note] : []
  for (const value of noteValues) {
    const m = /(?:^|;)\s*direction\s*:\s*([A-Za-z]+)/.exec(String(value))
    const parsed = m ? readValue(m[1]) : null
    if (parsed) return parsed
  }
  return 'uni'
}

/** The qualifier value to write for a directionality, or null when nothing should be written.
 *  `uni` writes nothing: the strand already says which way it points, and adding LEFT/RIGHT to
 *  every feature would put a qualifier into files that never had one. */
export function directionQualifierValue(d: Directionality, forward: boolean): string | null {
  if (d === 'bi') return 'BOTH'
  if (d === 'none') return 'NONE'
  return forward ? null : null
}
