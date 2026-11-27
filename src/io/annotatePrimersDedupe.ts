// The #111 decision: which matched oligos are NOT already drawn on the construct.
//
// Its own module, and for a mechanical reason rather than a tidiness one: `annotatePrimers.ts` reaches
// the OVE store, and the store graph drags `@teselagen/ove/ove.css` in with it, which the node test
// environment cannot parse ("Unknown file extension .css"). A decision that can be measured without a
// browser should not be reachable only through one.
import { isPrimerAnnotation } from '../map/annotations'
import type { PrimerLike } from './incompletePrimers'
import type { OligoHit } from './oligoMatch'

/**
 * Which way an annotation points, from whichever of the two fields it happens to carry.
 *
 * A file parsed from disk states `forward`; a hit and a primer this app wrote state `strand`. Keying
 * on `strand` alone made every reopened primer compare as `undefined` and therefore as a different
 * primer — the de-duplication was failing on its own terms even inside the one bucket it read.
 */
const dirOf = (p: { forward?: boolean; strand?: number }): number =>
  p.forward === false || p.strand === -1 ? -1 : 1

// Identity of a primer annotation, for de-duplication. NUL separates the parts because it cannot
// occur in a name, so no name can forge a collision. Write it as the ESCAPE, never as a raw byte:
// a literal NUL makes git treat the whole file as binary (guard: src/noRawControlChars.test.ts).
const keyOf = (p: { name?: string; start?: number; forward?: boolean; strand?: number }) =>
  `${p.name}\u0000${p.start}\u0000${dirOf(p)}`

/** Where a primer SITS, regardless of what it is called. Same span, same strand = the same site. */
const siteOf = (p: { start?: number; end?: number; forward?: boolean; strand?: number }) =>
  `${p.start}\u0000${p.end}\u0000${dirOf(p)}`

/** A site that is already drawn, but under a name the table does not use. */
export interface SiteUnderOtherName {
  hit: OligoHit
  /** The name(s) the construct already carries at that span and strand. */
  drawnAs: string[]
}

export interface HitClassification {
  /** To be written — one annotation per oligo NAME, even where two names share a site. */
  fresh: OligoHit[]
  /** Same name, same position — the table was simply re-run. Nothing to say and nothing to do. */
  alreadyThere: OligoHit[]
  /** The site exists on the map under a name that is NOT an oligo of the loaded tables. Not written,
   *  but NOT silent either. */
  underOtherName: SiteUnderOtherName[]
}

/**
 * Which matched oligos are not on the construct yet — the whole of the #111 decision, kept away
 * from the store so it can be measured without OVE.
 *
 * Already there means the same NAME at the same position: re-running the very table that wrote it.
 *
 * TWO OLIGOS CAN SHARE A SEQUENCE AND STILL BE TWO OLIGOS, AND EACH GETS ITS OWN ANNOTATION
 * (09.10.2026: both have to be entered separately). Of 2116 oligos in the real
 * tables, 16 sequences carry two names — a primer ordered a second time gets a second number, or one
 * oligo serves as forward in one construct and reverse in another. From v2.3.2 they were merged into
 * one annotation labelled "A / B"; that was a misreading of the request, which was only that the
 * second name must not be dropped. Now: one annotation per name, so each number is a primer of its
 * own on the map, in the Properties list and in the saved file.
 *
 * A site drawn under a name that is NOT one of this run's oligos at that site — the same oligo
 * annotated by SnapGene, SeqBuilder or by hand under its own label ("M13 fwd") — is REPORTED, not
 * written: there the table name would be a second annotation of the very same primer. A site drawn
 * under a SIBLING oligo (another table name binding the same site, e.g. written by an earlier run) is
 * not that case: the new name is written beside it. The site rule only looks at primer annotations —
 * a CDS that happens to share a span is not a primer being there.
 *
 * THE SITE RULE IS FOR THE WHOLE-TABLE RUN ONLY (issue #197, 11.11.2026: an oligo that had been
 * picked by its name, not on the map, could not be annotated and nothing said why). `chosenByName`
 * = the rows were narrowed by the name filter, i.e. the user picked these oligos: a picked oligo
 * whose NAME is not at its position is written, also where the site carries another name. The
 * rule is a guard against a whole table landing on top of primers that are drawn already, not a
 * veto against the one oligo that was asked for. Measured on the 181-file corpus with the four lab
 * lists: 630 hits in 33 constructs are held back by the site rule (pDC138: oJF482_1155_RBsq, its
 * site drawn as oJFB058), and 6 more only because the sibling that made them writable was filtered
 * away (`dev/oligo-tables/annotate-primers-blocked-hits-census.mjs`).
 */
export function classifyHits(hits: OligoHit[], onMap: PrimerLike[], opts: { chosenByName?: boolean } = {}): HitClassification {
  const named = new Set<string>()
  const drawnAt = new Map<string, string[]>()
  for (const p of onMap) {
    named.add(keyOf(p))
    if (!isPrimerAnnotation(p)) continue
    const site = siteOf(p)
    const nm = String(p.name ?? '')
    const at = drawnAt.get(site) ?? []
    if (!at.includes(nm)) at.push(nm)
    drawnAt.set(site, at)
  }
  // Which table oligos bind each site in THIS run — what tells a sibling oligo from a foreign label.
  const tableNamesAt = new Map<string, Set<string>>()
  for (const h of hits) {
    const site = siteOf(h)
    const set = tableNamesAt.get(site) ?? new Set<string>()
    set.add(h.name)
    tableNamesAt.set(site, set)
  }

  const fresh: OligoHit[] = []
  const alreadyThere: OligoHit[] = []
  const underOtherName: SiteUnderOtherName[] = []

  for (const h of hits) {
    if (named.has(keyOf(h))) { alreadyThere.push(h); continue }
    const site = siteOf(h)
    const drawn = drawnAt.get(site)
    const siblings = tableNamesAt.get(site)
    if (!opts.chosenByName && drawn && !drawn.some((nm) => siblings?.has(nm))) {
      underOtherName.push({ hit: h, drawnAs: drawn })
      continue
    }
    named.add(keyOf(h))
    fresh.push(h)
  }
  return { fresh, alreadyThere, underOtherName }
}

/**
 * The hits that are NOT on the construct yet. Thin wrapper over `classifyHits`, kept because it is
 * the shape three tests and one caller already speak (a project rule — one decision, one place).
 */
export function hitsNotOnMap(hits: OligoHit[], onMap: PrimerLike[]): OligoHit[] {
  return classifyHits(hits, onMap).fresh
}

/**
 * The sentence for sites that are drawn already, but not under the name the table uses. It names
 * BOTH sides (the number that was searched for and the one the construct carries), because either
 * half alone is what made this invisible in the first place.
 */
export function describeOtherNames(list: SiteUnderOtherName[]): string {
  const shown = list.slice(0, 3).map((u) => `${u.hit.name} = ${u.drawnAs.join(', ')}`).join('; ')
  return `${list.length} site${list.length === 1 ? '' : 's'} already annotated under another name (${shown}${list.length > 3 ? ', …' : ''}).`
}

/** What the dialog's Annotate button shows: how many primers it writes, its label, and why it cannot be pressed. */
export interface AnnotateButtonState {
  toWrite: number
  label: string
  /** The condition that disables the button, as a sentence; undefined while it can be pressed. */
  reason: string | undefined
}

/**
 * The Annotate button of the dialog, decided in ONE place: the count it writes (the same
 * `classifyHits` call the write makes), its label, and the reason whenever it is disabled.
 *
 * Issue #197: the button was disabled for `toWrite === 0` and stated a reason in one case of five
 * ("All N primers are already annotated"), which was also the sentence shown when the primer was
 * NOT annotated and only its site carried another name. The sentence that named both names lived
 * in a toast behind the disabled button and could not be reached. A disabled button without its
 * condition is a block nobody can act on, so every disabled state returns one, and each names the
 * condition that was tested.
 */
export function annotateButtonState(a: {
  /** The rows on screen (after the name filter). */
  hits: OligoHit[]
  onMap: PrimerLike[]
  /** The name filter holds text: the rows were picked. */
  chosenByName: boolean
  /** The lists have not been read from their files yet (the window just appeared). */
  reading: boolean
  /** One line per switched-on list whose file could not be read: "name: reason". */
  unreadable: string[]
  tableCount: number
  /** Lists that are switched on. */
  activeTableCount: number
  /** Oligos of the switched-on tables, as read from their files. */
  oligoCount: number
  /** Hits before the name filter. */
  allHitCount: number
  /** A selection scopes the run. */
  inSelection: boolean
}): AnnotateButtonState {
  const c = classifyHits(a.hits, a.onMap, { chosenByName: a.chosenByName })
  const toWrite = c.fresh.length
  // A table being added or rescanned does NOT hold the button back (it did until 2.16.60: with rows on
  // screen the button was grey for as long as a rescan walked a folder on the share, without a word).
  // What is on screen can be written; the rescan replaces the rows when it lands.
  if (toWrite > 0) return { toWrite, label: annotateLabel(toWrite), reason: undefined }
  if (a.hits.length > 0) {
    if (c.underOtherName.length === 0) {
      return { toWrite, label: 'Already annotated', reason: a.hits.length === 1 ? 'The primer is already annotated.' : `All ${a.hits.length} primers are already annotated.` }
    }
    const there = c.alreadyThere.length > 0 ? `${c.alreadyThere.length} already annotated. ` : ''
    return {
      toWrite,
      label: c.alreadyThere.length > 0 ? 'Already annotated' : 'Annotated under another name',
      reason: `${there}${describeOtherNames(c.underOtherName)} An oligo filtered by its name is annotated beside the existing one.`,
    }
  }
  if (a.tableCount === 0) return { toWrite, label: 'Annotate', reason: 'No oligo table is loaded.' }
  if (a.oligoCount === 0) {
    // No oligos at all has four different causes, and each is something else to do about it.
    if (a.activeTableCount === 0) return { toWrite, label: 'Annotate', reason: 'Every oligo table is switched off.' }
    if (a.reading) return { toWrite, label: 'Annotate', reason: 'The oligo tables are being read from their files.' }
    if (a.unreadable.length > 0) {
      const more = a.unreadable.length > 1 ? ` (and ${a.unreadable.length - 1} more)` : ''
      return { toWrite, label: 'Annotate', reason: `No oligos were read. ${a.unreadable[0]}${more}` }
    }
    return { toWrite, label: 'Annotate', reason: 'The loaded tables hold no oligos.' }
  }
  if (a.allHitCount > 0) return { toWrite, label: 'Annotate', reason: 'No matched oligo carries this name.' }
  return { toWrite, label: 'Annotate', reason: a.inSelection ? 'No oligo of the tables binds within the selection.' : 'No oligo of the tables binds to this sequence.' }
}

const annotateLabel = (n: number) => `Annotate ${n} primer${n === 1 ? '' : 's'}`
