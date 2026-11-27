// GenBank fidelity S2 — keep the location syntax a file states, even where the parser cannot model it.
//
// `genbankToJson` reduces every location to plain coordinate spans. It has no representation for
// unsure boundaries (`<1..500`, `700..>900`), for `order(...)` (segments in an order that is NOT a
// joined sequence), or for the between-base form (`55^56`). They are gone the moment the file is
// parsed, so no writer can put them back — and `join(...)` survives only partly (99 of 289 lost).
//
// Measured across the 188 GenBank files here: 129x `^`, 108x `>`, 99x join lost, 24x `<`, 8x order.
// NOT a genome-only problem: `>` appears in 23 files including pAGT10980-83.gb.
//
// APPROACH: remember the original location STRING beside the parsed document and paste it back into
// the exported text. Nothing is stored on the feature itself — a private qualifier would show up in
// the feature's notes in the UI, and this is bookkeeping, not annotation.
//
// THE KEY (measured before building, dev/gb-fidelity/match-rate.mjs): feature key + the FIRST and
// LAST number of the location matches 33 830 of 33 834 text blocks (100.0%), and 252 of 254 of the
// exotic ones. The obvious alternative — the full set of coordinates — reaches only 94.1%, because
// the parser merges some segments.
//
// AND THAT KEY IS THE SAFETY GUARD, not just a lookup. It is recomputed from the EXPORTED text, so a
// feature the user moved or resized no longer matches its stored string and simply keeps the
// coordinates the editor now holds. A wrong coordinate that looks right is worse than a lost `>`.
//
// WHAT THE KEY CANNOT SEE (whole-app review 22.11.2026): which of several features of one key a
// string belongs to, the strand, and the inner spans of a join. So the strings of a key are kept in
// the order of the file, one per block, and the caller hands them over per feature (`sourceSlotsOf`
// in preserveSourceText.ts, `rememberedLocationsFor` in exportSequence.ts): none for a feature whose
// spans were edited, and for a flipped one the string on the strand it has now.

/** Locations the parser CAN represent exactly; remembering those would be noise. */
const PLAIN = /^(complement\()?\d+(\.\.\d+)?\)?$/

/**
 * The buckets other than features and primers that the parser fills and the writer serialises, each
 * marked in the file by its `/pragma`. An annotation of such a bucket is a block of its own kind: a
 * Part over the span of a feature of the same type is not that feature.
 */
export const PRAGMA_BUCKETS: readonly { bucket: string; pragma: string }[] = [
  { bucket: 'parts', pragma: 'Teselagen_Part' },
  { bucket: 'warnings', pragma: 'j5_warning' },
  { bucket: 'assemblyPieces', pragma: 'j5_assembly_piece' },
  { bucket: 'lineageAnnotations', pragma: 'j5_lineage_annotation' },
]

/** The pragma of the bucket a feature block belongs to, '' for a feature or a primer. */
export function pragmaOfBlock(block: string): string {
  const m = /^\s+\/pragma="?([A-Za-z_0-9]+)"?\s*$/m.exec(block)
  return m && PRAGMA_BUCKETS.some((b) => b.pragma === m[1]) ? m[1] : ''
}

/** Feature key + first and last number of the location — see the header for why this one.
 *  Exported because restoreDroppedQualifiers matches on exactly the same key; two hand-kept copies
 *  of "the same idea" is the shape of a bug (see the enzyme filter value). */
export function locationKeyOf(featureKey: string, first: number, last: number, pragma = ''): string {
  return `${featureKey.toLowerCase()}\t${first}\t${last}${pragma ? `\t${pragma}` : ''}`
}

function numbersIn(location: string): number[] {
  return [...location.matchAll(/\d+/g)].map((m) => Number(m[0]))
}

/**
 * The original location strings of a GenBank text, keyed so they can be found again in the exported
 * text. Only keys with a location the parser cannot reproduce are kept, and of such a key EVERY
 * block's string in file order, the plain ones too: the n-th string is the n-th block's, so a plain
 * location beside an unsure one of the same type and span is not handed the unsure one's string.
 */
export function collectOriginalLocations(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!text.includes('FEATURES')) return out
  const body = text.split('FEATURES')[1].split(/\nORIGIN/)[0]
  for (const block of body.split(/\n(?=\s{5}\S)/)) {
    // The location runs from the feature key to the first qualifier line, and may wrap over several
    // lines; GenBank locations contain no spaces, so stripping whitespace rejoins them exactly.
    const m = /^\s{5}(\S+)\s+([\s\S]*?)(?=\n\s+\/|$)/.exec(block)
    if (!m) continue
    const location = m[2].replace(/\s+/g, '')
    const nums = numbersIn(location)
    if (nums.length < 1) continue
    ;(out[locationKeyOf(m[1], nums[0], nums[nums.length - 1], pragmaOfBlock(block))] ??= []).push(location)
  }
  for (const key of Object.keys(out)) if (out[key].every((location) => PLAIN.test(location))) delete out[key]
  return out
}

/**
 * A remembered location string for a feature the user has FLIPPED since the file was read. The
 * string says HOW a span is written (unsure ends, join, order, between bases); which strand it lies
 * on is the document's to say, and a flipped feature still has its unsure ends. Undefined where the
 * flip is not one enclosing `complement(...)` added or taken away (a trans-spliced join that mixes
 * strands): then the writer's location stands.
 */
export function flippedLocation(original: string, nowReverse: boolean): string | undefined {
  if (nowReverse) return original.includes('complement(') ? undefined : `complement(${original})`
  const inner = /^complement\((.*)\)$/.exec(original)?.[1]
  return inner && !inner.includes('complement(') ? inner : undefined
}

/** Wrap a location the way GenBank does: 80 columns, continuation lines indented to column 22. */
export function wrapLocation(featureKey: string, location: string): string {
  const head = `     ${featureKey.padEnd(16, ' ')}`
  const width = 80 - head.length
  if (location.length <= width) return head + location
  // Break after a comma, which is the only place a location may be split.
  const parts = location.split(/(?<=,)/)
  const lines: string[] = []
  let current = ''
  for (const part of parts) {
    if (current && (current + part).length > (lines.length === 0 ? width : 80 - 21)) {
      lines.push(current)
      current = ''
    }
    current += part
  }
  if (current) lines.push(current)
  return lines.map((l, i) => (i === 0 ? head + l : ' '.repeat(21) + l)).join('\n')
}

/**
 * Paste the remembered locations back into exported GenBank text. A block whose recomputed key is
 * not in the map is left exactly as the serializer wrote it — that covers both "nothing was
 * remembered for it" and "the user has since edited it".
 *
 * The strings of a key are taken in the order of the blocks of that key IN THIS TEXT; an entry that
 * is undefined or plain leaves its block alone. For a text that does not hold every feature of the
 * source in source order (one block lifted out, a feature deleted) the caller passes the strings of
 * the features it serialised (`rememberedLocationsFor` in exportSequence.ts).
 */
export function applyOriginalLocations(genbank: string, map: Record<string, (string | undefined)[]> | undefined): string {
  if (!map || Object.keys(map).length === 0 || !genbank.includes('FEATURES')) return genbank
  const head = genbank.slice(0, genbank.indexOf('FEATURES'))
  const rest = genbank.slice(genbank.indexOf('FEATURES'))
  const originAt = rest.search(/\nORIGIN/)
  const body = originAt < 0 ? rest : rest.slice(0, originAt)
  const tail = originAt < 0 ? '' : rest.slice(originAt)

  // Several features can share one key — pAGT10983.gb has three misc_features spanning 184..691,
  // two written `184..>691` and one `<184..>691`. Keeping a single string per key silently gave all
  // three the LAST one and lost the `<`. The strings are consumed in order instead: the parser
  // preserves feature order within a bucket, and so does the writer.
  const remaining: Record<string, (string | undefined)[]> = {}
  for (const [k, v] of Object.entries(map)) remaining[k] = [...v]

  const blocks = body.split(/\n(?=\s{5}\S)/)
  const rebuilt = blocks.map((block) => {
    const m = /^\s{5}(\S+)\s+([\s\S]*?)(?=\n\s+\/|$)/.exec(block)
    if (!m) return block
    const featureKey = m[1]
    const written = m[2].replace(/\s+/g, '')
    const nums = numbersIn(written)
    if (nums.length < 2) return block
    const queue = remaining[locationKeyOf(featureKey, nums[0], nums[nums.length - 1], pragmaOfBlock(block))]
    const original = queue?.shift()
    if (!original || original === written || PLAIN.test(original)) return block
    // Same span, richer syntax: swap the location, keep every qualifier line untouched.
    const qualifiers = block.slice(m[0].length)
    return wrapLocation(featureKey, original) + qualifiers
  })
  return head + rebuilt.join('\n') + tail
}
