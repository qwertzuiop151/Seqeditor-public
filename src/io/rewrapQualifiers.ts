// GenBank fidelity S5 — wrap qualifier values the way GenBank does: at a SPACE.
//
// `jsonToGenbank` wraps a long value by character count, so it breaks mid-word:
//     /note="origin of replication for the Pseudomonas plasmid p
//                          VS1 (Heeb et al., 2000)"
// Real GenBank breaks at a space and drops it, which is why reading joins the lines back WITH a
// space (see joinWrappedQualifiers). Put those two together and our own files rot: save, reopen,
// save turned `poly(A)` into `poly(A )`. MEASURED before this existed — 20 of 186 files changed
// their notes on the SECOND save (dev/gb-fidelity/two-pass.mjs).
//
// That is the shape of bug worth fearing: a single round trip looks clean, and the damage only
// accumulates as the file is used. So the fix is not to weaken the reader — it is to make what we
// WRITE standard, after which reading it back is exact.
//
// `/translation` is wrapped by character on purpose, in GenBank as here: a protein has no spaces to
// break at, and inserting one would be corruption.

const INDENT = 21
const LINE_WIDTH = 80
const CONTENT_WIDTH = LINE_WIDTH - INDENT

/** Qualifiers whose value is wrapped by character count rather than at spaces. */
const CHARACTER_WRAPPED = new Set(['translation'])

/** CR, CRLF and LF all become LF. Built from char codes so no editing pass can turn the pattern
 *  into a real line break — which happened once and left the file syntactically broken. */
const CR = String.fromCharCode(13)
const LF = String.fromCharCode(10)
function normalizeLineEndings(text: string): string {
  return text.split(CR + LF).join(LF).split(CR).join(LF)
}

/** Wrap one complete `/name="value"` string over as many lines as it needs. */
export function wrapQualifier(qualifier: string, characterWrapped: boolean): string[] {
  const pad = ' '.repeat(INDENT)
  if (qualifier.length <= CONTENT_WIDTH) return [pad + qualifier]
  const lines: string[] = []
  if (characterWrapped) {
    for (let i = 0; i < qualifier.length; i += CONTENT_WIDTH) lines.push(pad + qualifier.slice(i, i + CONTENT_WIDTH))
    return lines
  }
  let current = ''
  for (const token of qualifier.split(' ')) {
    if (!current) {
      current = token
    } else if ((current + ' ' + token).length <= CONTENT_WIDTH || token.startsWith('/')) {
      // A word that begins with a slash never starts a line (whole-app review 22.11.2026): every
      // reader takes such a line for a new qualifier, so the value came back cut off there and the
      // feature gained a qualifier named after the word. It stays on the line before, over-long.
      current += ' ' + token
    } else {
      lines.push(pad + current)
      current = token
    }
    // A token longer than the line is NOT broken. Breaking it would be undone as a SPACE on the
    // next read (continuation lines rejoin with one), which is how "X53392);C in the first" drifted
    // on the second save. An over-long line is cosmetic; a space inside an accession is corruption.
  }
  if (current) lines.push(pad + current)
  return lines
}

/**
 * Whether the quoted value of a qualifier, as far as it has been read, is still open. The writer's
 * input has every quote inside a value doubled (`doubleQuotesForExport`), so a value is closed
 * exactly when its text ends in an ODD run of quotes. An unquoted value is never open.
 */
function valueIsOpen(qualifier: string): boolean {
  const opened = /^\/[A-Za-z_0-9]+="/.exec(qualifier)
  if (!opened) return false
  const closingRun = /"*$/.exec(qualifier.slice(opened[0].length))![0].length
  return closingRun % 2 === 0
}

/**
 * Re-wrap every qualifier in the FEATURES table of an already-serialized GenBank text.
 *
 * Runs on OUR OWN output, so the incoming continuation lines are joined WITHOUT a space — that is
 * how jsonToGenbank broke them, mid-word and lossless. The result is then re-broken at spaces.
 */
export function rewrapQualifiers(genbank: string): string {
  // jsonToGenbank emits CRLF. Splitting on the newline alone would leave a stray CR at the end
  // of every line, and joining continuation lines would then bury it INSIDE the value — where it
  // survives one save and breaks the note in two on the next. Normalise once, here.
  genbank = normalizeLineEndings(genbank)
  const at = genbank.indexOf('FEATURES')
  if (at < 0) return genbank
  const head = genbank.slice(0, at)
  const rest = genbank.slice(at)
  const originAt = rest.search(/\nORIGIN/)
  const body = originAt < 0 ? rest : rest.slice(0, originAt)
  const tail = originAt < 0 ? '' : rest.slice(originAt)

  const out: string[] = []
  let pending: string | null = null
  let pendingName = ''
  const flush = () => {
    if (pending === null) return
    out.push(...wrapQualifier(pending, CHARACTER_WRAPPED.has(pendingName)))
    pending = null
    pendingName = ''
  }
  for (const line of body.split('\n')) {
    // A line that begins with a slash is a new qualifier only when the value before it is closed.
    // jsonToGenbank cuts a value by character count, and the cut can fall in front of a slash
    // (`...https://www.addgene.org` + `/12345/"`); taken for a qualifier, that line ended the note
    // unterminated and became a qualifier of its own (whole-app review 22.11.2026).
    const start = pending !== null && valueIsOpen(pending) ? null : /^\s{15,}\/([A-Za-z_0-9]+)/.exec(line)
    if (start) {
      flush()
      pending = line.trimStart()
      pendingName = start[1]
      continue
    }
    if (pending !== null && /^\s{15,}\S/.test(line)) {
      // Strip exactly the INDENT, never `trimStart()`. jsonToGenbank slices by character count, so
      // its cut can land on a space — and that space is then the first character of the
      // continuation line, part of the value. Trimming it welded words together: "Derived by"
      // became "Derivedby" and "prediction method" became "predictionmethod", 147 notes in
      // CP028685.1.seq alone. Measured after the fact, which is why it is spelled out here.
      pending += line.replace(new RegExp(`^ {0,${INDENT}}`), '')
      continue
    }
    flush()
    out.push(line)
  }
  flush()
  return head + out.join('\n') + tail
}
