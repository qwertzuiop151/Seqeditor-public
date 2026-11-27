// GenBank fidelity S3c — put back EVERY qualifier the parser drops, not one name at a time.
//
// `genbankToJson` consumes a few qualifiers into its own fields and then forgets them:
//   /label   -> the feature NAME   (written back as /label, so nothing is lost)
//   /gene    -> the feature NAME    (14 793 lost across the corpus here)
//   /direction -> nothing at all    (51 lost — and it is the qualifier issue #88 is about)
// and any qualifier a future version decides to absorb would join them silently.
//
// So this restores by RULE rather than by list: whatever the text states on a feature and the parsed
// feature does not carry, is added back. The guiding principle of the fidelity work is that an editor
// may not discard information merely because it does not display it.
//
// MATCHING is the location key measured for preserveLocations (feature key + first and last number
// of the location): 33 830 of 33 834 text blocks, 100.0%. Position, not name, because a value like
// `/direction=LEFT` says nothing about which feature it belongs to.
//
// /label is the one deliberate exception: the writer already emits it from the feature name, so
// restoring it as well would produce the qualifier twice.

/**
 * The location key, INLINE and not imported. It must stay identical to `locationKeyOf` in
 * preserveLocations.ts — `restoreDroppedQualifiers.test.ts` asserts that against the real function,
 * so a drift fails the build rather than silently matching nothing.
 *
 * Why a copy at all: the fidelity harness loads these modules directly with node's TypeScript
 * stripping, which cannot resolve an extension-less relative import. The alternative (a shared
 * module) would push the same problem one file further down.
 */
function locationKeyOf(featureKey: string, first: number, last: number): string {
  return `${featureKey.toLowerCase()}	${first}	${last}`
}

/**
 * Qualifiers the exporter re-creates from a parsed field. Restoring them is not merely redundant —
 * for the colours it is DESTRUCTIVE: jsonToGenbank's note loop skips any note called `color` or
 * `labelColor` outright (`if (key === "color" || key === "labelColor") return`), so putting the
 * qualifier back into notes makes the writer drop it instead of emitting the colour it already holds
 * in the feature's own field. Measured: adding them cost 166 `/color` qualifiers.
 */
const WRITTEN_FROM_FIELDS = new Set(['label', 'color', 'labelColor'])

export interface QualifierBearer {
  arrowheadType?: unknown
  type?: string
  name?: string
  start?: number
  end?: number
  locations?: { start: number; end: number }[]
  notes?: Record<string, unknown>
}

/** The qualifiers of every feature block a GenBank text has, per location key, the blocks of a key in file order. */
function qualifierBlocksInText(text: string): Map<string, Record<string, string[]>[]> {
  const map = new Map<string, Record<string, string[]>[]>()
  if (!text.includes('FEATURES')) return map
  const body = text.split('FEATURES')[1].split(/\nORIGIN/)[0]
  for (const block of body.split(/\n(?=\s{5}\S)/)) {
    const head = /^\s{5}(\S+)\s+([\s\S]*?)(?=\n\s+\/|$)/.exec(block)
    if (!head) continue
    const nums = [...head[2].replace(/\s+/g, '').matchAll(/\d+/g)].map((m) => Number(m[0]))
    if (nums.length < 2) continue
    const key = locationKeyOf(head[1], nums[0], nums[nums.length - 1])
    const qualifiers: Record<string, string[]> = {}
    // Qualifier lines only — the value may be quoted, bare, or absent (a flag like /pseudo).
    for (const m of block.matchAll(/^\s+\/([A-Za-z_0-9]+)(?:=("?)([\s\S]*?)\2)?[ \t]*$/gm)) {
      const name = m[1]
      const value = (m[3] ?? '').replace(/\s*\n\s+/g, ' ')
      ;(qualifiers[name] ??= []).push(value)
    }
    const blocks = map.get(key)
    if (blocks) blocks.push(qualifiers)
    else map.set(key, [qualifiers])
  }
  return map
}

/** The qualifiers of several blocks as one: each name with the values of all of them, in file order. */
function merged(blocks: Record<string, string[]>[]): Record<string, string[]> {
  if (blocks.length === 1) return blocks[0]
  const out: Record<string, string[]> = {}
  for (const block of blocks) for (const [name, values] of Object.entries(block)) (out[name] ??= []).push(...values)
  return out
}

/** Every qualifier a GenBank text states, keyed by feature key + first/last coordinate (blocks that share a key are read as one). */
export function qualifiersInText(text: string): Map<string, Record<string, string[]>> {
  const map = new Map<string, Record<string, string[]>>()
  for (const [key, blocks] of qualifierBlocksInText(text)) map.set(key, merged(blocks))
  return map
}

/**
 * The pragmas by which the parser sorts a block into a bucket of its own (Parts and the j5 ones)
 * instead of into the features. INLINE and not imported, like the location key above;
 * `preserveSourceText.parts.test.ts` asserts it against PRAGMA_BUCKETS in preserveLocations.ts.
 */
export const BUCKET_PRAGMAS: ReadonlySet<string> = new Set(['Teselagen_Part', 'j5_warning', 'j5_assembly_piece', 'j5_lineage_annotation'])

/** A note the parser removes from a feature: it takes EVERY note containing "sequence:" for a primer's bases. */
const statesSequence = (note: string): boolean => note.toLowerCase().includes('sequence:')

/** The location key of a PARSED feature, in the 1-based numbers the text uses. */
export function keyOfFeature(f: QualifierBearer): string | null {
  const segs = f.locations?.length ? f.locations : [{ start: f.start ?? -1, end: f.end ?? -1 }]
  if (segs[0].start < 0) return null
  return locationKeyOf(f.type ?? '', segs[0].start + 1, segs[segs.length - 1].end + 1)
}

/**
 * Add back every qualifier the text states and the parsed feature lost. Never overwrites one that
 * is already there, and never invents one: the source is the file.
 */
export function restoreDroppedQualifiers(text: string, features: QualifierBearer[]): number {
  const stated = qualifierBlocksInText(text)
  if (stated.size === 0) return 0
  // WHICH BLOCK IS WHOSE (whole-app review 22.11.2026). Blocks that share a key (two primers binding
  // one site) were read as one, so each of the features was given the qualifiers of all of them. The
  // n-th feature of a key is the n-th block of that key, as everywhere else in the fidelity code; only
  // where the two counts differ (the parser put a block into another bucket) are they still read as one.
  const featuresOfKey = new Map<string, number>()
  for (const f of features) {
    const key = keyOfFeature(f)
    if (key) featuresOfKey.set(key, (featuresOfKey.get(key) ?? 0) + 1)
  }
  const seenOfKey = new Map<string, number>()
  let restored = 0
  for (const f of features) {
    const key = keyOfFeature(f)
    if (!key) continue
    // A block the parser sorts into a bucket of its own (a Part) is no feature's block: read as one
    // with it, a feature over the same span was given `/pragma="Teselagen_Part"` and was a Part itself
    // after its next rewrite.
    const blocks = stated.get(key)?.filter((block) => !(block.pragma ?? []).some((p) => BUCKET_PRAGMAS.has(p)))
    if (!blocks?.length) continue
    const nth = seenOfKey.get(key) ?? 0
    seenOfKey.set(key, nth + 1)
    const qualifiers = blocks.length === featuresOfKey.get(key) ? blocks[nth] : merged(blocks)
    for (const [name, values] of Object.entries(qualifiers)) {
      if (WRITTEN_FROM_FIELDS.has(name)) continue
      // /note is restored VALUE BY VALUE where the feature kept some (whole-app review 22.11.2026):
      // the parser removes every note containing "sequence:", also from a feature that is no primer
      // (`/note="consensus sequence: TATAAT"`), and with the other notes still there the name was
      // "already present" and the removed one was gone from any rewritten block. Each goes back to
      // the place it has in the file. (A primer's own bases are then not written a second time: see
      // statedBasesOnce in exportSequence.ts.)
      const kept = f.notes?.note
      if (name === 'note' && Array.isArray(kept)) {
        const dropped = values.map((value, at) => ({ value, at })).filter(({ value }) => statesSequence(value) && !kept.includes(value))
        if (!dropped.length) continue
        const note = [...kept]
        for (const { value, at } of dropped) note.splice(Math.min(at, note.length), 0, value)
        f.notes = { ...f.notes, note }
        restored += dropped.length
        continue
      }
      if (f.notes && name in f.notes) continue
      // /direction is the awkward one: the parser turns BOTH and NONE into `arrowheadType` and
      // deletes the note, and the writer re-creates the qualifier FROM that field — so restoring
      // the note as well emits /direction twice (measured). LEFT and RIGHT leave arrowheadType
      // undefined, and those are the ones that genuinely need the note back.
      if (name === 'direction' && f.arrowheadType !== undefined) continue
      f.notes = { ...f.notes, [name]: values }
      restored++
    }
  }
  return restored
}
