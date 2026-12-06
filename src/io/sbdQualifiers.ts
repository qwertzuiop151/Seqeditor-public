// The GenBank-style qualifier text at the end of a `.sbd` feature record — read AND written.
//
// WHY THIS EXISTS: the first writer (a record cloner, deleted 2026-11-24) INHERITED this text from
// whatever record it cloned.
// That is what made "add a feature" unsafe to ship — 0 of the seed's 51 records have an empty tail,
// so every created feature silently carried another annotation's `/organism`, `/pair` or `/primer`,
// and none of the target's own `/note`, `/gene` or `/product` was written at all. Writing the tail
// instead of inheriting it is the single missing piece behind "save any construct as `.sbd`".
//
// THE GRAMMAR IS MEASURED, first over 1300 records from 25 corpus files (2026-09-09, with probes
// deleted together with the old writer), then over every record of the corpus:
//
//   · a record is its head + this text; the head states its own length (354 + 62 per segment, so
//     416 for an ordinary one-segment annotation; `sbdRecordLayout.ts`);
//   · the text is `/key=value` entries separated AND terminated by a single CR (\r). 1225 CRs, not
//     one LF anywhere, and every tail ends with one;
//   · no value contains a CR: 0 of 1300 records have a \r that is not followed by `/`, so an entry
//     never spans a separator and parsing needs no escape rule;
//   · the value is QUOTED for some keys and BARE for others, and it is per KEY rather than per
//     value: note/gene/product/translation/organism/mol_type/dnas_title/pair/primer/db_xref … are
//     quoted, while current/label/codon_start/direction are bare, consistently;
//   · NOTHING in the head states the tail's length, the record's length or the number of
//     qualifiers — checked explicitly against every byte of the head, in u8, u32BE and u32LE. The
//     length lives in the container's table entry, which `sbdContainer.buildSbdContainer` computes
//     when the file is written. That is what makes writing a tail of a different length safe.
//
// The gate for all of this is `dev/sbd-re/qualifier-roundtrip-census.mjs`: it parses every real
// record's tail and emits it again, and requires the bytes back. An emitter that reproduces
// SeqBuilder's own output on the whole corpus is one that may write new records.

export interface SbdQualifier {
  key: string
  value: string
}

/**
 * Keys SeqBuilder writes WITHOUT quotes. Measured, not chosen — `dev/sbd-re/qualifier-quoting-census.mjs`
 * over **18 914 records and 39 distinct keys**: every occurrence of these seven is bare, every
 * occurrence of the other thirty-two is quoted, and **not one key is mixed**. So the rule is a
 * property of the KEY, not of the value, and no value-shaped heuristic is needed.
 *
 * The first version of this list came from a 25-file sample and was missing `transl_table`,
 * `anticodon` and `number` — the round-trip gate failed on the first run and named them. That is
 * the entire reason the gate exists, and it is why a sample is not a census.
 *
 * The default for an unknown key is QUOTED, which is also GenBank's rule for free text.
 */
const BARE_VALUE_KEYS: ReadonlySet<string> = new Set([
  'label', 'current', 'codon_start', 'direction', 'transl_table', 'anticodon', 'number',
])

/** Keys that are SeqBuilder's own bookkeeping rather than annotation content (`sbdBinary.ts`). */
export const INTERNAL_QUALIFIER_KEYS: ReadonlySet<string> = new Set(['current', 'dnas_title'])

const isBare = (key: string) => BARE_VALUE_KEYS.has(key)

/**
 * Split a record's qualifier text into entries.
 *
 * Anything that is not `/key=value` is DROPPED rather than guessed at — the corpus contains no such
 * entry, so a caller that hits one is holding something this grammar does not describe, and
 * inventing a key for it would put a fiction into a file.
 */
export function parseQualifierTail(text: string): SbdQualifier[] {
  const out: SbdQualifier[] = []
  for (const part of text.split('\r')) {
    if (!part) continue
    const m = /^\/([A-Za-z_0-9]+)=([\s\S]*)$/.exec(part)
    if (!m) continue
    const key = m[1]
    let value = m[2]
    if (!isBare(key) && value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1)
    }
    out.push({ key, value })
  }
  return out
}

/** The inverse: entries back to the exact byte shape SeqBuilder writes. */
export function formatQualifierTail(quals: readonly SbdQualifier[]): string {
  let out = ''
  for (const q of quals) {
    const value = sanitiseQualifierValue(q.value)
    out += isBare(q.key) ? `/${q.key}=${value}\r` : `/${q.key}="${value}"\r`
  }
  return out
}

/**
 * Make a value safe for this grammar without changing what it says.
 *
 * A CR or LF would end the entry mid-value and turn the rest into a phantom qualifier, so line
 * breaks become spaces. The text is stored one byte per character (latin-1, as SeqBuilder stores
 * an accented letter). A value holding a character OUTSIDE latin-1 is stored whole as UTF-8, which
 * is what the files that came through SnapGene carry and what the reader decodes again
 * (`sbdBinary.decodeValue`); such a character used to be dropped without a word.
 */
export function sanitiseQualifierValue(value: string): string {
  const flat = value.replace(/[\r\n]+/g, ' ')
  let latin = true
  for (let i = 0; i < flat.length; i++) if (flat.charCodeAt(i) > 0xff) { latin = false; break }
  if (latin) return flat
  let out = ''
  for (const byte of new TextEncoder().encode(flat)) out += String.fromCharCode(byte)
  return out
}

/** One entry of the qualifier text, CR included. */
function formatQualifier(key: string, value: string): string {
  const v = sanitiseQualifierValue(value)
  return isBare(key) ? `/${key}=${v}\r` : `/${key}="${v}"\r`
}

/**
 * The qualifier text with the values of ONE key replaced, every other entry kept byte for byte.
 *
 * This is how an edited qualifier is written into an existing record: the record's text also holds
 * entries the app does not show (SeqBuilder's own `/current`, `/dnas_title`, tool bookkeeping such
 * as `/database`), and rewriting the whole text from what the app shows would delete them. The new
 * entries stand where the key's first entry stood, or at the end when the key is new; an empty
 * `values` removes the key.
 */
export function replaceQualifierValues(text: string, key: string, values: readonly string[]): string {
  const parts = text.split('\r')
  const terminated = parts.length > 0 && parts[parts.length - 1] === ''
  if (terminated) parts.pop()
  const isKey = (part: string): boolean => part.startsWith(`/${key}=`)
  const first = parts.findIndex(isKey)
  const fresh = values.map((v) => formatQualifier(key, v).slice(0, -1))
  const out: string[] = []
  parts.forEach((part, i) => {
    if (i === first) out.push(...fresh)
    if (!isKey(part)) out.push(part)
  })
  if (first < 0) out.push(...fresh)
  return out.length ? out.join('\r') + '\r' : ''
}

/** The entries that MIRROR an annotation's name: `/label` (GenBank writes the name as /label) and SeqBuilder's own `/dnas_title`. */
const NAME_MIRROR_KEYS: ReadonlySet<string> = new Set(['label', 'dnas_title'])

/**
 * The qualifier text after the annotation was RENAMED: the first `/label` and the first `/dnas_title`
 * whose whole value is the old name state the new one, quoted or bare; every other entry stays byte
 * for byte. SeqBuilder's own rename also rewrote a `/gene` equal to the name (pDC128_02 -> _03:
 * `/gene="bla"` became `/gene="bla_RENAMED"`), but here the open window keeps that /gene, /note or
 * /organism as it was (the user did not edit it), so writing the new name into it made the saved file
 * and the window disagree (review level C, c2-01, 06.12.2026: 29 of the 51 renames of pDC128.sbd).
 */
export function renameInQualifierText(text: string, oldName: string, newName: string): string {
  if (!oldName) return text
  const parts = text.split('\r')
  const done = new Set<string>()
  for (let i = 0; i < parts.length; i++) {
    const m = /^\/([A-Za-z_0-9]+)=([\s\S]*)$/.exec(parts[i])
    if (!m) continue
    const key = m[1]
    if (!NAME_MIRROR_KEYS.has(key) || done.has(key)) continue
    let value = m[2]
    if (!isBare(key) && value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    if (value !== sanitiseQualifierValue(oldName)) continue
    parts[i] = formatQualifier(key, newName).slice(0, -1)
    done.add(key)
  }
  return parts.join('\r')
}

/**
 * The qualifier text for an annotation of OURS, as it should be written into a new record.
 *
 * `notes` is the same shape the reader produces and the GenBank parser fills: key → values. Every
 * value becomes its own entry, because that is how a repeated qualifier is expressed.
 *
 * `/label` is written from the annotation's NAME, and always: the name also lives in the record's
 * padded name field, but `/label` is what a GenBank export of the file carries, and a construct
 * whose features lose their names on the way out is the failure this whole exercise is about. It is
 * emitted FIRST when the notes do not state one, so the file reads the way SeqBuilder writes it.
 *
 * SeqBuilder's own bookkeeping keys are NOT copied (`current`, `dnas_title`): they describe the
 * file that produced them, not the annotation.
 */
export function qualifiersForAnnotation(ann: {
  name?: string
  notes?: Record<string, unknown> | null
}): SbdQualifier[] {
  const out: SbdQualifier[] = []
  const notes = ann.notes ?? {}
  const hasLabel = Object.prototype.hasOwnProperty.call(notes, 'label')
  const name = (ann.name ?? '').trim()
  if (name && !hasLabel) out.push({ key: 'label', value: name })

  for (const [key, raw] of Object.entries(notes)) {
    if (INTERNAL_QUALIFIER_KEYS.has(key)) continue
    if (!/^[A-Za-z_0-9]+$/.test(key)) continue
    for (const value of Array.isArray(raw) ? raw : [raw]) {
      if (value === null || value === undefined) continue
      const text = typeof value === 'string' ? value : String(value)
      out.push({ key, value: text })
    }
  }
  return out
}
