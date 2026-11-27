// issue #138 — annotate one named oligo out of a large table ("if you know what primer you want
// but dont know where exactly it binds").
//
// The field FILTERS THE HIT LIST under it (module review 2026-10-10: it filters
// the list below instead of rescanning the whole table). From v2.10.x to 2.12.0 it narrowed which oligos
// were MATCHED and printed a sentence about the oligos of the table that did not bind — counts and
// names of things that were never on screen, which made no sense. Now the table is matched
// once, the typed terms filter the rows, and Annotate writes exactly the rows that are left. An
// empty list after filtering says enough; there is no message.
import type { OligoHit } from './oligoMatch'

/** The whitespace-separated, lower-cased terms of a query; empty when nothing was typed. */
export function nameQueryTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/**
 * Keep the hits whose oligo NAME contains every term (case-insensitive substring, terms ANDed),
 * so "1960 jf" finds `oJF1960` whichever order they are typed in. No terms = every hit.
 */
export function filterHitsByName<H extends Pick<OligoHit, 'name'>>(hits: H[], query: string): H[] {
  const terms = nameQueryTerms(query)
  if (!terms.length) return hits
  return hits.filter((h) => {
    const n = h.name.toLowerCase()
    return terms.every((t) => n.includes(t))
  })
}
