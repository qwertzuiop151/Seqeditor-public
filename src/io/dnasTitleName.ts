// A DNASTAR GenBank export states a feature's NAME in its own qualifier, `/dnas_title` — and
// bio-parsers does not know that key, so those annotations arrive called "Untitled Feature".
//
// Found through issue #132: five .sbd files built from GenBank were opened in SeqBuilder at the
// institute and "manch features hatten keinen namen (in d4)". D4 is GUS5tel.gbk, whose 26
// annotations state their names two different ways — 14 in `/note`, 12 in `/dnas_title` — and it
// was exactly the twelve that came out unnamed. So the .sbd writer was innocent: it wrote the names
// it was given, and it was given "Untitled Feature".
//
// The loss is therefore in READING, and it is not confined to the .sbd round trip: opening such a
// file in the app shows the same unnamed features. Measured over the GenBank files on this machine
// before deciding to build anything: 14 of 22 carry `/dnas_title`, 81 qualifiers in
// all, and 46 annotations were left unnamed by it.
//
// Same family as `restoreGeneQualifier` / `restoreDroppedQualifiers`: put back what the file
// states, never invent. The qualifier is KEPT in the notes as well — it is what the file says, and
// removing it would change the text on the way out.

/** The shape this needs: an annotation with a name and the parsed qualifiers. */
export interface NamableAnnotation {
  name?: string
  notes?: Record<string, unknown>
}

/** bio-parsers' placeholder for an annotation it found no name for. */
const UNNAMED = /^\s*untitled\s+(feature|part|primer)\s*$/i

/** True when the parser gave this annotation no name of its own. */
export function isUnnamed(a: NamableAnnotation): boolean {
  const n = (a.name ?? '').trim()
  return n === '' || UNNAMED.test(n)
}

/**
 * The name a `/dnas_title` states, or null. A qualifier can arrive as a string or as a one-element
 * array depending on how the parser folded repeats, and an EMPTY value is not a name — several
 * files carry `/pair=""` beside it, so a blank string is a real case and not a hypothetical.
 */
export function dnasTitleOf(a: NamableAnnotation): string | null {
  const raw = a.notes?.dnas_title
  const first = Array.isArray(raw) ? raw[0] : raw
  if (typeof first !== 'string') return null
  const title = first.trim()
  return title === '' ? null : title
}

/**
 * Give every unnamed annotation the name its own `/dnas_title` states. Returns how many were
 * renamed, so a caller can measure rather than assume. An annotation that already has a name keeps
 * it — the file may state both, and the parser's choice is not ours to overrule.
 */
export function applyDnasTitleNames(annotations: NamableAnnotation[]): number {
  let renamed = 0
  for (const a of annotations) {
    if (!isUnnamed(a)) continue
    const title = dnasTitleOf(a)
    if (title === null) continue
    a.name = title
    renamed++
  }
  return renamed
}

// issues #176/#177: Geneious writes the NAME of every feature in `/standard_name` (a regular INSDC
// qualifier), which bio-parsers does not use as a name either. Measured on the pair
// `pJAW_00_21 - Amp_pSC101_mScarlet.gb/.gbk`: 36 annotations, 23 "Untitled Feature", 10 named
// "Geneious type: promoter" (the first `/note`, a type label) and only the two CDS named properly —
// while 29 of them state a real name in `/standard_name`. The SeqBuilder re-save gives the same
// result, so the detour changes nothing.
//
// WHERE IT RANKS (30.10.2026: the standard name wins): the parser names a feature from the
// first of label, gene, ApEinfo_label, name, product, region_name, organism, locus_tag, note. The
// explicit display names at the head of that list keep their place; `/standard_name` goes in front
// of everything from `/product` down, so it beats a product ("AmpR" over "beta-lactamase") and the
// note fallback ("BBa_J72163 GlpT Promoter" over "Geneious type: promoter").

/** Qualifiers bio-parsers reads as the name BEFORE it would look at /product. `/label` is the
 *  fifth, but the parser consumes it, so it is not in the notes and is asked about separately. */
const EXPLICIT_NAME_QUALIFIERS = ['gene', 'ApEinfo_label', 'name']

/** The name a `/standard_name` states, or null (an empty value is not a name). */
export function standardNameOf(a: NamableAnnotation): string | null {
  const raw = a.notes?.standard_name
  const first = Array.isArray(raw) ? raw[0] : raw
  if (typeof first !== 'string') return null
  const name = first.trim()
  return name === '' ? null : name
}

/**
 * Give every annotation the name its `/standard_name` states, unless the file names it more
 * explicitly (`/label`, `/gene`, `/ApEinfo_label`, `/name`). `labelStated` answers the one question
 * the parsed annotation cannot: the parser consumes `/label`, so only the file text knows whether
 * there was one. Returns how many were renamed.
 */
export function applyStandardNames(annotations: NamableAnnotation[], labelStated: (a: NamableAnnotation) => boolean): number {
  let renamed = 0
  for (const a of annotations) {
    const std = standardNameOf(a)
    if (std === null || a.name === std) continue
    if (labelStated(a)) continue
    const explicit = EXPLICIT_NAME_QUALIFIERS.some((q) => {
      const v = a.notes?.[q]
      const first = Array.isArray(v) ? v[0] : v
      return typeof first === 'string' && first.trim() !== ''
    })
    if (explicit) continue
    a.name = std
    renamed++
  }
  return renamed
}
