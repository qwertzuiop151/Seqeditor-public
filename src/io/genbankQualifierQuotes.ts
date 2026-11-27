// A double quote and a backslash inside a GenBank qualifier value, through reading and writing.
//
// GenBank writes a qualifier value between double quotes, and a double quote INSIDE the value doubled:
//   /note="similar to ""hypothetical protein"" from E. coli"
// bio-parsers reads a value up to the FIRST inner quote and drops the rest (`val.replace(/".*/g, "")`), turns every
// backslash into a space, and writes a quote in a value as it is, undoubled, so its own output is cut short by its
// own reader. Whole-app review 22.11.2026: the note above was read as "similar to ", shown like that, and written
// back like that as soon as the block was rebuilt; a note typed with a quote in the annotation dialog lost its end
// on the next open. Real files here have such notes (pJF1485.gb: `/note="""A"" overhang from GreenGate"`).
//
// Done in OUR layer, like every other repair around the parser (a patched bundle is lost by `git pull`):
//   reading  the two characters are swapped for stand-ins before the parser sees the text (`shieldQualifierValues`)
//            and swapped back on the parsed annotations (`unshieldAnnotations`);
//   writing  a quote in a value or a name is doubled on the export copy (`doubleQuotesForExport`).

/** Stand-ins from the Unicode private use area: no file and no keyboard produces them, and the parser passes them through. */
const QUOTE = ''
const BACKSLASH = ''

const QUALIFIER_LINE = /^(\s{15,}\/[A-Za-z_0-9]+=")(.*)"(\s*)$/

/**
 * In GenBank text whose wrapped qualifier values are already joined onto one line (`normalizeGenbankText`): put a
 * stand-in for every double quote and backslash INSIDE a quoted value. A doubled quote is one literal quote; a single
 * quote inside a value (not valid GenBank, but written by older versions of this program) is read as one too.
 */
export function shieldQualifierValues(text: string): string {
  if (!text.includes('="')) return text
  let changed = false
  const lines = text.split('\n').map((line) => {
    if (!line.includes('="')) return line
    const m = QUALIFIER_LINE.exec(line)
    if (!m) return line
    const inner = m[2]
    if (!inner.includes('"') && !inner.includes('\\')) return line
    changed = true
    return `${m[1]}${inner.replace(/""/g, QUOTE).replace(/"/g, QUOTE).replace(/\\/g, BACKSLASH)}"${m[3]}`
  })
  return changed ? lines.join('\n') : text
}

const unshield = (s: string): string => (s.includes(QUOTE) || s.includes(BACKSLASH) ? s.split(QUOTE).join('"').split(BACKSLASH).join('\\') : s)

interface Annotation {
  name?: unknown
  notes?: Record<string, unknown>
}

/** Put the real characters back into the names and qualifier values of parsed annotations (in place). */
export function unshieldAnnotations(annotations: readonly Annotation[]): void {
  for (const a of annotations) {
    if (!a) continue
    if (typeof a.name === 'string') a.name = unshield(a.name)
    if (!a.notes) continue
    for (const key of Object.keys(a.notes)) {
      const v = a.notes[key]
      if (typeof v === 'string') a.notes[key] = unshield(v)
      else if (Array.isArray(v)) a.notes[key] = v.map((x) => (typeof x === 'string' ? unshield(x) : x))
    }
  }
}

/**
 * Double every quote in the names and qualifier values of the EXPORT COPY (in place; never the live document), so the
 * writer's `/key="value"` is valid GenBank and reads back whole.
 */
export function doubleQuotesForExport(annotations: readonly Annotation[]): void {
  const dbl = (s: string): string => (s.includes('"') ? s.replace(/"/g, '""') : s)
  for (const a of annotations) {
    if (!a) continue
    if (typeof a.name === 'string') a.name = dbl(a.name)
    if (!a.notes) continue
    for (const key of Object.keys(a.notes)) {
      const v = a.notes[key]
      if (typeof v === 'string') a.notes[key] = dbl(v)
      else if (Array.isArray(v)) a.notes[key] = v.map((x) => (typeof x === 'string' ? dbl(x) : x))
    }
  }
}
