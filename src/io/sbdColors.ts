// SeqBuilder `.sbd` per-TYPE colour palette (BL-25 colour decode, 2026-07-13).
//
// This module decodes the per-TYPE palette: the full GenBank type vocabulary, each with a fill and
// an outline RGB, replicated across 8 STYLE/view blocks (we read the first). It was found by diffing
// three fill-only fixtures — recolouring the `promoter` feature changed ONLY the `promoter` type
// entry, and the feature RECORDS were byte-identical across colours.
//
// CORRECTION (2026-08-05): that observation was right, but the conclusion drawn from it — "colour is
// per type, NOT per instance" — is FALSE, and this comment asserted it as proven for three weeks.
// The institute round of 2026-08-05 recoloured a single `misc_feature` and the change landed in a
// DIFFERENT table: `OBJINFO`, 149 records of 35 bytes, one per drawable object, same STYLE shape.
// It is provably per-object and not a shared palette — NINE of those records carried #ff8000 and
// exactly ONE moved. So a `.sbd` has TWO colour layers:
//     TDATA/TINFO+STYLE  the type default   (this module)
//     OBJINFO            a per-object override
// The three fixtures only ever exercised the first, because the colour was set on the TYPE there.
// This is very likely what the 7 known colour outliers are — all `misc_feature`, all sitting at an
// unexpected STYLE offset, i.e. carrying an override instead of taking the type default.
//
// The override is NOT read yet, and cannot be until one thing is measured: `OBJINFO` carries no
// names, so which record belongs to which feature is unknown. The obvious guess (same order as the
// feature list) was tested and FALSIFIED — index 1 would be a `primer_bind` where a `misc_feature`
// was edited. Two files from the institute (recolour the FIRST feature, then the LAST) settle it;
// they are block B of the RE3 worklist. Until then this module's palette is the whole story we can
// tell, and it is the correct story for every feature that has no override.
//
// Entry layout (see src/fixtures/sbd-re/SBD-Write-RE_Findings.md):
//   TINFO … "<type>" <gap> STYLE 00 00 00 <id> …zero-pad… 10 40 <flag> <fill RGB> <x> <outline RGB>
//   e.g. promoter →                                        10 40 01     ff 00 00   00   c0 c0 c0
// Outline default (inactive) = c0 c0 c0 grey.
//
// This is a pure decoder. It is NOT wired into the editor's colouring yet: whether the
// file's type palette should override the app's curated scheme (strand primers green/
// red, CDS blue in appearance.ts) is a product decision. It also underpins colour WRITE
// (patch a type's fill/outline across the 8 blocks).

// The colour of a type sits at a FIXED offset from its `STYLE` tag:
//   STYLE +33..+35  fill RGB
//   STYLE +37..+39  outline RGB   ("c0c0c0" is SeqBuilder's inactive-outline default)
//
// This replaces a marker search that was wrong in a way that looked right. The old decoder scanned
// for the byte pair `10 40`, treating it as a fill marker, and then walked back up to 96 bytes for a
// `STYLE` tag. But `10 40` is not a marker: it is part of an 8-byte field at +24..+31 whose value
// DIFFERS per type. It happens to be `10 40` for some types and not for others — promoter yes,
// rep_origin (`f0 3f`) and 3'UTR (`00 40`) no. So the decoder silently returned only the types whose
// field happened to match, 18 of them, and reported that as the palette.
//
// Nothing errored and the 18 it did return were correct, which is why it survived: `promoter` still
// reads `8080ff` under the new anchoring, exactly as before. What was missing were the commonest
// types of all — CDS, primer_bind, rep_origin, 3'UTR.
//
// The self-check that makes the new anchoring trustworthy: every type appears once per view block,
// eight times in total, and under STYLE+33/+37 all eight agree for all 172 types. A wrong offset
// would have to be wrong identically eight times over.
//
// Found because seqaligner ported this decoder to Python, got the same 18 types, and asked whether
// the file really only colours a subset. Agreement between an implementation and its own port is not
// evidence — see .planning/BACKLOG.md.

// Byte offsets inside a STYLE entry, relative to the `STYLE` tag. The block header is 8 bytes of
// padded tag + a u32 length, so tag+12 is the payload and these are the payload offsets found at the
// institute (2026-08-05) shifted by that 12.
//
// WHAT THIS FILE CALLED `outline` UNTIL 2026-08-06 WAS THE WRONG FIELD. +37 is a third colour slot
// that holds c0c0c0 in essentially every entry — which is exactly why it read as "SeqBuilder's
// inactive-outline default" and never looked wrong. The real outline is at +21, and it MATTERS:
// `misc_feature` in pDC128 has fill = white and outline = 804000, so the outline is the only colour
// it has. Reading the fill alone made every misc_feature in the file fall through to our own scheme.
const FILL_AT = 33
const OUTLINE_AT = 21
/** Marker byte before each RGB triple: 01 = this colour is drawn, 00 = it is not. */
const OUTLINE_ON_AT = 20
const FILL_ON_AT = 32

/**
 * The u32 straight after `STYLE` in a real colour entry. Measured: 2008 of the file's 4446 `STYLE`
 * tags carry it, and it is what separates an entry from the other things called STYLE.
 *
 * It is not decoration. Dropping the old marker search made the scan over-collect instead of
 * under-collect: without this filter the decoder invents types like `prom` with fill `54594c`, which
 * is the ASCII of `TYL` read out of a neighbouring `STYLE` string. The give-away is the replicate
 * count — a type appears exactly 8 times, once per view block, and the unfiltered scan produced
 * types with 9 and 18. With the filter every one of the 102 types has exactly 8, and all 8 agree.
 */
const ENTRY_MARK = 35

export interface SbdTypeColor {
  /** 6-hex fill colour, e.g. "ff0000". */
  fill: string
  /** 6-hex outline colour. */
  outline: string
  /** Whether SeqBuilder actually draws that fill / that outline. */
  fillOn: boolean
  outlineOn: boolean
}

/**
 * The colour a reader should show for an entry, or undefined when the file states none.
 *
 * FILL ONLY, on purpose (2026-08-06: "outline is not relevant, only filling colour"). This
 * app has no outline concept in any of its three views, so an outline could only be shown by
 * painting it as a fill — which is not what SeqBuilder draws either (it draws a white box with a
 * coloured border). What is measurable is the size of what we give up: against SnapGene's reading of
 * 13 `.sbd` files (`dev/sbd-re/sbd_object_colour_oracle.py`, 141 features matched by COORDINATES),
 * using the outline where there is no fill would agree on 34 more features — nearly all
 * `misc_feature`, whose type has no fill at all. Those keep falling back to our own scheme, which is
 * a deliberate choice and not an oversight; flipping it is one `return` here.
 *
 * The FLAG is honoured, which is new: 782 of 11 854 type entries across the corpus carry a non-white
 * fill RGB that SeqBuilder does NOT draw. Reading the RGB alone paints colours the file says are
 * off. Measured over the same 13 exports: 0 features change from right to wrong.
 */
export function effectiveColor(entry: SbdTypeColor | undefined): string | undefined {
  if (!entry) return undefined
  if (entry.fillOn && entry.fill.toLowerCase() !== DEFAULT_FILL) return entry.fill
  return undefined
}

function hex3(bytes: Uint8Array, at: number): string {
  let s = ''
  for (let i = 0; i < 3; i++) s += bytes[at + i].toString(16).padStart(2, '0')
  return s
}

// Read the ASCII type name that precedes a STYLE colour entry. The name is the
// printable run just before the `<u32> STYLE` gap; GenBank type names may start with
// a digit/quote/dash (5'UTR, 3'UTR, -35_signal), so don't require a leading letter.
function typeNameBefore(bytes: Uint8Array, styleOff: number): string | null {
  // back up over the 4-byte gap immediately before "STYLE"
  let end = styleOff - 4
  if (end <= 0) return null
  const isName = (b: number) =>
    (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39) || '_\'()/. -'.includes(String.fromCharCode(b))
  let start = end
  while (start > 0 && isName(bytes[start - 1])) start--
  const name = String.fromCharCode(...bytes.subarray(start, end)).trim()
  return name.length >= 2 && name.length <= 40 ? name : null
}

const STYLE_TAG = [0x53, 0x54, 0x59, 0x4c, 0x45] // "STYLE"

// Yield every colour-table entry: the `STYLE` offset and the type name in front of it. Each type
// appears once per view block (8 copies), so a type yields 8 identical entries.
function* colorEntries(bytes: Uint8Array): Generator<{ off: number; type: string }> {
  outer: for (let i = 0; i + OUTLINE_AT + 3 < bytes.length; i++) {
    for (let k = 0; k < STYLE_TAG.length; k++) if (bytes[i + k] !== STYLE_TAG[k]) continue outer
    const mark =
      ((bytes[i + 5] << 24) | (bytes[i + 6] << 16) | (bytes[i + 7] << 8) | bytes[i + 8]) >>> 0
    if (mark !== ENTRY_MARK) continue
    const type = typeNameBefore(bytes, i)
    if (type) yield { off: i, type }
  }
}

/** Every colour-table entry in file order: type + fill/outline (6-hex) + byte offset.
 * A type recurs once per view block (~8×). Exposed for tests + future colour wiring. */
export function listColorEntries(buffer: ArrayBuffer): { type: string; fill: string; outline: string; offset: number }[] {
  const bytes = new Uint8Array(buffer)
  const out: { type: string; fill: string; outline: string; offset: number }[] = []
  for (const { off, type } of colorEntries(bytes)) {
    out.push({ type, ...styleAt(bytes, off), offset: off })
  }
  return out
}

/** The colour half of a STYLE entry, read in ONE place so read and write cannot drift apart. */
function styleAt(bytes: Uint8Array, off: number): SbdTypeColor {
  return {
    fill: hex3(bytes, off + FILL_AT),
    outline: hex3(bytes, off + OUTLINE_AT),
    fillOn: bytes[off + FILL_ON_AT] === 1,
    outlineOn: bytes[off + OUTLINE_ON_AT] === 1,
  }
}

/**
 * Parse SeqBuilder's per-type colour palette from a `.sbd`. Returns a map of feature
 * type -> {fill, outline} (6-hex). Types not present return undefined (caller falls
 * back to its own default). Entries are de-duplicated by type (the ~8 view copies agree).
 */
export function readTypeColors(buffer: ArrayBuffer): Map<string, SbdTypeColor> {
  const bytes = new Uint8Array(buffer)
  const out = new Map<string, SbdTypeColor>()
  for (const { off, type } of colorEntries(bytes)) {
    if (out.has(type)) continue
    out.set(type, styleAt(bytes, off))
  }
  return out
}

// SeqBuilder's inactive/default fill = white; treat it as "no colour" so those
// features fall back to our scheme rather than rendering as white boxes.
const DEFAULT_FILL = 'ffffff'

interface Colorable {
  type?: string
  color?: string
}
function featuresOf(sd: unknown): Colorable[] {
  const f = (sd as { features?: unknown })?.features
  if (Array.isArray(f)) return f as Colorable[]
  if (f && typeof f === 'object') return Object.values(f as Record<string, Colorable>)
  return []
}

/**
 * Apply the `.sbd` file's own per-type colours to FEATURES, in place (fill-only):
 * a feature with no colour whose type has a non-white palette entry gets that colour.
 * White (SeqBuilder's default) is skipped so the app's scheme fills it instead.
 * PRIMERS are intentionally left untouched — their strand-based green/red (appearance
 * .ts) is a deliberate directional cue and would be lost to the palette's flat
 * per-type primer colour. Author decision 2026-07-13: file colours win, our scheme is
 * the fallback. Returns the same object for chaining.
 *
 * NOT CALLED ON OPEN SINCE 2026-09-27, reversed by decision: the app palette wins for every
 * construct (openSbd.ts). Kept, with its tests, as the verified reader of the file's colours.
 */
export function applySbdTypeColors<T>(sequenceData: T, buffer: ArrayBuffer): T {
  const palette = readTypeColors(buffer)
  for (const f of featuresOf(sequenceData)) {
    if (f.color || !f.type) continue // fill-only
    const colour = effectiveColor(palette.get(f.type))
    if (colour) f.color = `#${colour}`
  }
  return sequenceData
}

function assertHex6(name: string, v: string): void {
  if (!/^[0-9a-fA-F]{6}$/.test(v)) throw new Error(`writeTypeColor: ${name} must be 6-hex RGB, got ${JSON.stringify(v)}`)
}

/**
 * Set a feature TYPE's colour in a `.sbd`, patching the fill (and optional outline) RGB
 * across ALL of its STYLE view-block copies. Length-neutral (RGB is a fixed 3 bytes each),
 * so no offset/size-header fix-up is needed. Returns a fresh ArrayBuffer; the caller's
 * buffer is untouched. `type` is a GenBank feature type (e.g. "promoter", "CDS") — colour
 * in `.sbd` is per type, not per feature instance.
 *
 * `outline` is OPTIONAL and omitting it leaves the file's own outline untouched — the app has no
 * outline of its own, and a colour we cannot represent must not be overwritten by one we invented
 * (2026-08-06). Black is the default only where a record is created from nothing and the
 * field has to hold something; it is never used to replace an outline a file already has.
 *
 * NOTE: SeqBuilder also refreshes derived UV-star / FXIF caches near EOF on save; we deliberately
 * do NOT (they are not authoritative — the STYLE palette is). A file written this way must
 * still be confirmed to reopen correctly in SeqBuilder (author). Verified to reproduce
 * SeqBuilder's own STYLE bytes byte-for-byte via the red→green fixture oracle test.
 */
export function writeTypeColor(buffer: ArrayBuffer, type: string, fill: string, outline?: string): ArrayBuffer {
  assertHex6('fill', fill)
  if (outline !== undefined) assertHex6('outline', outline)
  const bytes = new Uint8Array(buffer.slice(0))
  const fillBytes = [parseInt(fill.slice(0, 2), 16), parseInt(fill.slice(2, 4), 16), parseInt(fill.slice(4, 6), 16)]
  const outBytes =
    outline === undefined
      ? null
      : [parseInt(outline.slice(0, 2), 16), parseInt(outline.slice(2, 4), 16), parseInt(outline.slice(4, 6), 16)]
  let patched = 0
  for (const { off, type: t } of colorEntries(bytes)) {
    if (t !== type) continue
    // Same anchoring as the reader — `off` is now the STYLE tag, not a marker inside the entry.
    for (let k = 0; k < 3; k++) bytes[off + FILL_AT + k] = fillBytes[k]
    // Writing an RGB is not enough: the byte in front of it says whether SeqBuilder draws the fill
    // at all, and 782 entries across the corpus carry a colour with it switched off. Setting a
    // colour and leaving that at 0 would produce a file that looks unchanged.
    bytes[off + FILL_ON_AT] = 1
    if (outBytes) {
      for (let k = 0; k < 3; k++) bytes[off + OUTLINE_AT + k] = outBytes[k]
      bytes[off + OUTLINE_ON_AT] = 1
    }
    patched++
  }
  if (patched === 0) throw new Error(`writeTypeColor: no STYLE entry found for type ${JSON.stringify(type)}`)
  return bytes.buffer
}
