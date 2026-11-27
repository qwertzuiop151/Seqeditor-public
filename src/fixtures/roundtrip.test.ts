// VALID-03 — Round-trip fidelity harness (the phase's single empirical deliverable).
//
// Pipeline (all pure-JS, headless — no browser/OVE UI needed):
//   dense.gb --genbankToJson--> sequenceData (import)
//            --jsonToGenbank--> GenBank text  (OVE's OWN exporter code path)
//            --genbankToJson--> sequenceData' (reopen)
// then diff FIELD-BY-FIELD (matched by feature name) against the imported data
// AND the typed ground-truth in dense.expected.ts.
//
// This MEASURES what OVE's own exporter (jsonToGenbank, the same serializer OVE's
// File->Export->GenBank uses) preserves vs drops on the installed bio-parsers
// 0.4.38 — it does NOT assume issue #607. The console.table emitted below is the
// preserved-vs-dropped fidelity table the go/no-go decision doc (Plan 03) quotes.
//
// Run: `npx vitest run src/fixtures/roundtrip.test.ts`

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genbankToJson, jsonToGenbank } from '@teselagen/bio-parsers'
import { describe, expect, it } from 'vitest'
import { denseExpected } from './dense.expected'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const gb = readFileSync(path.join(__dirname, 'dense.gb'), 'utf8')

interface AnyFeature {
  name: string
  type: string
  start: number
  end: number
  forward: boolean
  color?: string
  notes: Record<string, string[]>
}

// --- The round-trip, run once and shared across every assertion below. --------
const imported = genbankToJson(gb)[0].parsedSequence
// jsonToGenbank's .d.ts requires an options arg and types the return as
// `string | false`; at runtime it always yields the serialized text here.
const exported = jsonToGenbank(imported, {}) as string // OVE's own GenBank serializer
const reopened = genbankToJson(exported)[0].parsedSequence

// Combine features + primers into a single name-keyed view per stage, tagging
// which category bucket each landed in (so demotion primer->feature is caught).
type Tagged = AnyFeature & { category: 'features' | 'primers' }
function byName(seq: {
  features: AnyFeature[]
  primers: AnyFeature[]
}): Map<string, Tagged> {
  const m = new Map<string, Tagged>()
  for (const f of seq.features) m.set(f.name, { ...f, category: 'features' })
  for (const p of seq.primers) m.set(p.name, { ...p, category: 'primers' })
  return m
}

const impMap = byName(imported)
const reMap = byName(reopened)

// --- Build the field-by-field fidelity table (preserved vs dropped). ----------
type Row = {
  feature: string
  field: string
  imported: string
  reopened: string
  preserved: boolean
}
const rows: Row[] = []
function cmp(feature: string, field: string, a: unknown, b: unknown) {
  const as = JSON.stringify(a) ?? 'undefined'
  const bs = JSON.stringify(b) ?? 'undefined'
  rows.push({ feature, field, imported: as, reopened: bs, preserved: as === bs })
}

for (const [name, imp] of impMap) {
  const re = reMap.get(name)
  cmp(name, 'present', true, re !== undefined)
  if (!re) continue
  cmp(name, 'type', imp.type, re.type)
  cmp(name, 'start', imp.start, re.start)
  cmp(name, 'end', imp.end, re.end)
  cmp(name, 'forward', imp.forward, re.forward)
  cmp(name, 'category', imp.category, re.category)
  cmp(name, 'color(feat.color)', imp.color, re.color)
  cmp(name, 'notes', imp.notes, re.notes)
}

// Emit the durable fidelity table. This is the artifact Plan 03's decision doc
// quotes; also print a per-field summary line for quick scanning.
const dropped = rows.filter((r) => !r.preserved)
// eslint-disable-next-line no-console
console.log(
  `\n=== VALID-03 ROUND-TRIP FIDELITY (bio-parsers 0.4.38, jsonToGenbank) ===`,
)
// eslint-disable-next-line no-console
console.table(
  rows.map((r) => ({
    feature: r.feature.slice(0, 28),
    field: r.field,
    preserved: r.preserved ? 'YES' : 'DROPPED',
    value: r.imported.slice(0, 40),
  })),
)
// eslint-disable-next-line no-console
console.log(
  dropped.length === 0
    ? 'OVE bug #607 VERDICT: NOT reproduced — all fields (incl. /note) survive OVE’s own exporter round-trip. PROCEED-clean.'
    : `OVE bug #607 VERDICT: ${dropped.length} field(s) not byte-identical after round-trip: ${dropped
        .map((d) => `${d.feature}:${d.field}`)
        .join(', ')}`,
)

describe('VALID-03 — sequence-level fidelity (MUST survive to proceed)', () => {
  it('preserves the exact sequence (case-normalized) and length', () => {
    expect(reopened.sequence.toLowerCase()).toBe(imported.sequence.toLowerCase())
    expect(reopened.sequence.length).toBe(denseExpected.length)
  })

  it('preserves the circular topology', () => {
    expect(reopened.circular).toBe(true)
    expect(reopened.circular).toBe(imported.circular)
  })

  it('preserves feature and primer counts (no demotion or loss)', () => {
    expect(reopened.features.length).toBe(imported.features.length)
    expect(reopened.primers.length).toBe(imported.primers.length)
    expect(reopened.features.length).toBe(denseExpected.features.length)
    expect(reopened.primers.length).toBe(denseExpected.primers.length)
  })
})

describe('VALID-03 — feature-level fidelity, matched by name (MUST survive)', () => {
  it('preserves every feature: type, coordinates, strand, and category bucket', () => {
    for (const [name, imp] of impMap) {
      const re = reMap.get(name)
      expect(re, `feature "${name}" missing after round-trip`).toBeDefined()
      expect(re!.type, `type of "${name}"`).toBe(imp.type)
      expect(re!.start, `start of "${name}"`).toBe(imp.start)
      expect(re!.end, `end of "${name}"`).toBe(imp.end)
      expect(re!.forward, `strand of "${name}"`).toBe(imp.forward)
      expect(re!.category, `category bucket of "${name}"`).toBe(imp.category)
    }
  })

  it('preserves the origin-spanning feature (start > end) intact', () => {
    const spanning = denseExpected.features.find((f) => f.originSpanning)!
    const re = reMap.get(spanning.name)
    expect(re, 'origin-spanning feature lost').toBeDefined()
    expect(re!.start).toBe(spanning.start)
    expect(re!.end).toBe(spanning.end)
    expect(re!.start).toBeGreaterThan(re!.end) // still wraps the origin
  })

  it('keeps primers in the primers bucket (not demoted to features)', () => {
    for (const p of denseExpected.primers) {
      const re = reMap.get(p.name)
      expect(re, `primer "${p.name}" lost`).toBeDefined()
      expect(re!.category).toBe('primers')
      expect(re!.type).toBe('primer_bind')
    }
  })
})

describe('VALID-03 — OVE bug #607 /note characterization (the primary go/no-go signal)', () => {
  it('OVE’s own exporter writes /note lines (refutes OVE bug #607 on 0.4.38)', () => {
    // Direct evidence in the serialized GenBank text, not just the reparse.
    expect(exported).toMatch(/\/note="Encodes reporter protein"/)
    // The multi-note feature keeps BOTH notes through the full round-trip.
    const multi = reMap.get('First note on this feature')!
    expect(multi.notes.note).toEqual([
      'First note on this feature',
      'Second note on this feature',
    ])
  })

  it('preserves every note key/value on every feature (byte-identical)', () => {
    for (const [name, imp] of impMap) {
      const re = reMap.get(name)!
      expect(re.notes, `notes of "${name}"`).toEqual(imp.notes)
    }
  })
})

describe('VALID-03 — color landing characterization (where does color survive?)', () => {
  it('/color remaps to feat.color and survives round-trip', () => {
    const cds = reMap.get('Encodes reporter protein')!
    expect(cds.color).toBe('#FF0000')
  })

  it('/ApEinfo_fwdcolor survives only in notes (NOT feat.color) — a known, acceptable gap', () => {
    const term = reMap.get('Untitled Feature')!
    expect(term.color).toBeUndefined()
    expect(term.notes.ApEinfo_fwdcolor).toEqual(['#00FF00'])
    // The value is NOT lost — Phase 3's authoritative export owns re-homing it.
  })
})

describe('VALID-03 — overall verdict', () => {
  it('records zero dropped fields in the fidelity table (PROCEED-clean)', () => {
    expect(
      dropped,
      `dropped fields: ${dropped.map((d) => `${d.feature}:${d.field}`).join(', ')}`,
    ).toHaveLength(0)
  })
})

// ===========================================================================
// SAVE-05 — post-EDIT round-trip fidelity (the M1 release gate).
//
// The M0 blocks above prove parse -> OVE-export -> reopen is lossless. That is
// NOT enough for M1: the real risk is a USER EDIT silently corrupting an
// annotation on the way back out. So here we mutate `imported` the way the UI
// edits would (add feature, rev-comp a range, edit a base, add a primer), then
// push the MUTATED sequenceData through OVE's own serializer and reopen it. If
// any added edit is lost — OR if the edit collaterally drops a pre-existing
// dense annotation — this gate goes red loudly.
//
// This exercises EDIT-03 (rev-comp)'s automated slice and SAVE-05 (the gate).
// ===========================================================================

// Case-preserving reverse-complement over ACGT (a slice flip is enough to
// exercise the EDIT-03 path — NOT a general rev-comp module, which OVE owns).
const COMPLEMENT: Record<string, string> = {
  a: 't', t: 'a', g: 'c', c: 'g', n: 'n',
  A: 'T', T: 'A', G: 'C', C: 'G', N: 'N',
}
function reverseComplement(seq: string): string {
  return seq
    .split('')
    .reverse()
    .map((b) => COMPLEMENT[b] ?? b)
    .join('')
}

// Deep-clone so the shared `imported`/`exported`/`reopened` constants (and every
// M0 assertion above) are completely unaffected by the mutations below.
const edited = structuredClone(imported) as typeof imported & {
  features: AnyFeature[]
  primers: AnyFeature[]
  sequence: string
}

// (1) ADD a new feature — as the "Add annotation" UI action would.
const ADDED_FEATURE: AnyFeature = {
  name: 'Added by edit',
  type: 'misc_feature',
  start: 1000,
  end: 1049,
  forward: true,
  notes: { note: ['Added by edit'] },
}
edited.features.push({ ...structuredClone(ADDED_FEATURE), strand: 1 } as AnyFeature)

// (2) REVERSE-COMPLEMENT a sub-range in place (length-preserving) AND tag it
//     with a reverse-strand feature — exercises EDIT-03's automated slice.
const RC_START = 1300
const RC_END = 1330 // exclusive slice end; feature end is inclusive (RC_END - 1)
{
  const slice = edited.sequence.slice(RC_START, RC_END)
  const rc = reverseComplement(slice)
  edited.sequence =
    edited.sequence.slice(0, RC_START) + rc + edited.sequence.slice(RC_END)
}
const REVCOMP_FEATURE: AnyFeature = {
  name: 'Rev-comp region',
  type: 'misc_feature',
  start: RC_START,
  end: RC_END - 1,
  forward: false,
  notes: { note: ['Reverse-complemented insert'] },
}
edited.features.push({ ...structuredClone(REVCOMP_FEATURE), strand: -1 } as AnyFeature)

// (3) EDIT a single base (length-preserving) at a neutral position.
const EDIT_POS = 660 // between the promoter (699) and origin, inside no added edit
const ORIGINAL_BASE = edited.sequence[EDIT_POS]!.toLowerCase()
const NEW_BASE = ORIGINAL_BASE === 'a' ? 'c' : 'a'
edited.sequence =
  edited.sequence.slice(0, EDIT_POS) +
  NEW_BASE +
  edited.sequence.slice(EDIT_POS + 1)

// (4) ADD a new primer to the primers bucket — must NOT be demoted to features.
const ADDED_PRIMER: AnyFeature = {
  name: 'Added primer',
  type: 'primer_bind',
  start: 1400,
  end: 1420,
  forward: true,
  notes: { note: ['Added by edit'] },
}
edited.primers.push({ ...structuredClone(ADDED_PRIMER), strand: 1 } as AnyFeature)

// Round-trip the MUTATED sequenceData through OVE's own exporter and reopen.
const exportedEdited = jsonToGenbank(edited, {}) as string
const reopenedEdited = genbankToJson(exportedEdited)[0].parsedSequence
const reEditMap = byName(reopenedEdited)

// Loud, OVE bug #607-style summary of any post-edit loss (mirrors the table above).
const postEditDrops: string[] = []
for (const exp of [...denseExpected.features, ...denseExpected.primers]) {
  const re = reEditMap.get(exp.name)
  if (!re) {
    postEditDrops.push(`${exp.name}:MISSING`)
    continue
  }
  if (re.type !== exp.type) postEditDrops.push(`${exp.name}:type`)
  if (re.start !== exp.start) postEditDrops.push(`${exp.name}:start`)
  if (re.end !== exp.end) postEditDrops.push(`${exp.name}:end`)
  if (JSON.stringify(re.notes) !== JSON.stringify(exp.notes))
    postEditDrops.push(`${exp.name}:notes`)
}
for (const added of ['Added by edit', 'Rev-comp region', 'Added primer'])
  if (!reEditMap.get(added)) postEditDrops.push(`${added}:MISSING(added)`)
// eslint-disable-next-line no-console
console.log(
  `\n=== SAVE-05 POST-EDIT ROUND-TRIP GATE (add feature/primer, rev-comp, base-edit) ===`,
)
// eslint-disable-next-line no-console
console.log(
  postEditDrops.length === 0
    ? 'SAVE-05 VERDICT: post-edit round-trip lossless — all edits survived AND every pre-existing dense annotation intact. GATE GREEN.'
    : `SAVE-05 VERDICT: ${postEditDrops.length} post-edit loss(es): ${postEditDrops.join(', ')} — GATE RED.`,
)

describe('SAVE-05 — post-edit round-trip fidelity (the M1 release gate)', () => {
  it('Test A: the ADDED feature survives with type/coords/strand/note', () => {
    const re = reEditMap.get('Added by edit')
    expect(re, 'added feature lost on export→reopen').toBeDefined()
    expect(re!.category).toBe('features')
    expect(re!.type).toBe('misc_feature')
    expect(re!.start).toBe(ADDED_FEATURE.start)
    expect(re!.end).toBe(ADDED_FEATURE.end)
    expect(re!.forward).toBe(true)
    expect(re!.notes.note).toEqual(['Added by edit'])
  })

  it('Test B: the ADDED primer survives in the primers bucket (not demoted)', () => {
    const re = reEditMap.get('Added primer')
    expect(re, 'added primer lost on export→reopen').toBeDefined()
    expect(re!.category).toBe('primers')
    expect(re!.type).toBe('primer_bind')
    expect(re!.start).toBe(ADDED_PRIMER.start)
    expect(re!.end).toBe(ADDED_PRIMER.end)
    expect(re!.notes.note).toEqual(['Added by edit'])
  })

  it('Test C: the rev-comp\'d feature\'s reverse strand survives the round-trip', () => {
    const re = reEditMap.get('Rev-comp region')
    expect(re, 'rev-comp feature lost on export→reopen').toBeDefined()
    expect(re!.forward, 'reverse strand not preserved').toBe(false)
    expect(re!.start).toBe(REVCOMP_FEATURE.start)
    expect(re!.end).toBe(REVCOMP_FEATURE.end)
  })

  it('Test D: the base edit is present in the reopened sequence', () => {
    expect(reopenedEdited.sequence.length).toBe(imported.sequence.length)
    expect(reopenedEdited.sequence[EDIT_POS]!.toLowerCase()).toBe(NEW_BASE)
    expect(reopenedEdited.sequence[EDIT_POS]!.toLowerCase()).not.toBe(
      ORIGINAL_BASE,
    )
  })

  it('Test E: ALL pre-existing dense annotations survive the mutated round-trip', () => {
    // The edit must not collaterally drop or corrupt anything already there:
    // original 5 features + 2 primers, with type/coords/strand/notes/category
    // (incl. the origin-spanning feature) all intact.
    for (const exp of [...denseExpected.features, ...denseExpected.primers]) {
      const re = reEditMap.get(exp.name)
      expect(re, `pre-existing "${exp.name}" dropped by the edit`).toBeDefined()
      expect(re!.type, `type of "${exp.name}"`).toBe(exp.type)
      expect(re!.start, `start of "${exp.name}"`).toBe(exp.start)
      expect(re!.end, `end of "${exp.name}"`).toBe(exp.end)
      expect(re!.forward, `strand of "${exp.name}"`).toBe(exp.forward)
      expect(re!.category, `category of "${exp.name}"`).toBe(exp.category)
      expect(re!.notes, `notes of "${exp.name}"`).toEqual(exp.notes)
    }

    // And the origin-spanning feature still wraps the origin (start > end).
    const spanning = denseExpected.features.find((f) => f.originSpanning)!
    const re = reEditMap.get(spanning.name)!
    expect(re.start).toBeGreaterThan(re.end)
  })

  it('records zero post-edit losses (the gate is green)', () => {
    expect(
      postEditDrops,
      `post-edit losses: ${postEditDrops.join(', ')}`,
    ).toHaveLength(0)
  })
})

// ===========================================================================
// SAVE-03 — release gate through the AUTHORITATIVE backend export path.
//
// The blocks above exercise OVE's OWN serializer (jsonToGenbank). This block
// closes the M2 release gate through the REAL authoritative path instead: the
// dense construct exported by the since-removed Biopython backend (build_genbank ->
// /api/export/genbank, Plan 03-01) and committed as the golden `dense.backend.gb`,
// reopened with genbankToJson. The backend is gone (the app is standalone); the golden
// file it produced stays as the oracle — that is the whole point of a golden file.
//
// The concrete SAVE-03 win over OVE's own exporter is COLORS: the backend
// re-homes OVE `feat.color` to `/color` (+ `/ApEinfo_fwdcolor`), so on reopen
// the CDS lands back with `feat.color === '#FF0000'`. That, plus sequence,
// types, strands, primer bucketing, and multi-/note surviving, is what makes
// A project rule (save round-trip = release gate) FULLY pass through the
// authoritative path — not just OVE's own exporter.
//
// The golden is regenerated by `node scripts/gen-dense-backend-gb.mjs` (see that
// file's header). It MUST be the backend's output, never OVE's.
// ===========================================================================

const backendGb = readFileSync(path.join(__dirname, 'dense.backend.gb'), 'utf8')
const backendReopened = genbankToJson(backendGb)[0].parsedSequence
const backendMap = byName(backendReopened)

// The authoritative exporter re-homes `feat.color` to BOTH `/color` and
// `/ApEinfo_fwdcolor` (SAVE-03). On reopen `/color` remaps to `feat.color`
// (asserted directly below) while `/ApEinfo_fwdcolor` legitimately lands as an
// EXTRA note key — the color is GAINED, never dropped. So notes fidelity is a
// "nothing dropped" subset check: every ORIGINAL note key/value must survive;
// the added color qualifier is expected, not a loss.
function notesDropped(
  exp: Record<string, string[]>,
  re: Record<string, string[]>,
): boolean {
  for (const [k, v] of Object.entries(exp)) {
    if (JSON.stringify(re[k]) !== JSON.stringify(v)) return true
  }
  return false
}

// Loud, OVE bug #607-style summary of any loss through the AUTHORITATIVE path (colors
// included — the whole point of this gate).
const backendDrops: string[] = []
for (const exp of [...denseExpected.features, ...denseExpected.primers]) {
  const re = backendMap.get(exp.name)
  if (!re) {
    backendDrops.push(`${exp.name}:MISSING`)
    continue
  }
  if (re.type !== exp.type) backendDrops.push(`${exp.name}:type`)
  if (re.start !== exp.start) backendDrops.push(`${exp.name}:start`)
  if (re.end !== exp.end) backendDrops.push(`${exp.name}:end`)
  if (re.forward !== exp.forward) backendDrops.push(`${exp.name}:strand`)
  if (re.category !== exp.category) backendDrops.push(`${exp.name}:bucket`)
  if (notesDropped(exp.notes, re.notes)) backendDrops.push(`${exp.name}:notes`)
}
// The concrete color win: the CDS reopens with feat.color re-homed.
{
  const cds = backendMap.get('Encodes reporter protein')
  if (!cds) backendDrops.push('Encodes reporter protein:MISSING')
  else if (cds.color !== '#FF0000')
    backendDrops.push(`Encodes reporter protein:color(${cds.color})`)
}
// eslint-disable-next-line no-console
console.log(
  `\n=== SAVE-03 M2 RELEASE GATE — AUTHORITATIVE BACKEND EXPORT PATH (dense.backend.gb) ===`,
)
// eslint-disable-next-line no-console
console.log(
  backendDrops.length === 0
    ? 'SAVE-03 VERDICT: backend export round-trip lossless — sequence/types/strands/primers/notes intact AND feat.color re-homed (#FF0000). GATE GREEN.'
    : `SAVE-03 VERDICT: ${backendDrops.length} loss(es) through the authoritative path: ${backendDrops.join(', ')} — GATE RED.`,
)

describe('SAVE-03 — release gate through the AUTHORITATIVE backend export path', () => {
  it('preserves the exact sequence (case-normalized) and length through the backend', () => {
    expect(backendReopened.sequence.toLowerCase()).toBe(
      denseExpected.sequence.toLowerCase(),
    )
    expect(backendReopened.sequence.length).toBe(denseExpected.length)
  })

  it('preserves circular topology and feature/primer counts', () => {
    expect(backendReopened.circular).toBe(true)
    expect(backendReopened.features.length).toBe(denseExpected.features.length)
    expect(backendReopened.primers.length).toBe(denseExpected.primers.length)
  })

  it('preserves every feature: type, coordinates, strand, bucket, and notes', () => {
    for (const exp of [...denseExpected.features, ...denseExpected.primers]) {
      const re = backendMap.get(exp.name)
      expect(re, `"${exp.name}" missing after backend round-trip`).toBeDefined()
      expect(re!.type, `type of "${exp.name}"`).toBe(exp.type)
      expect(re!.start, `start of "${exp.name}"`).toBe(exp.start)
      expect(re!.end, `end of "${exp.name}"`).toBe(exp.end)
      expect(re!.forward, `strand of "${exp.name}"`).toBe(exp.forward)
      expect(re!.category, `bucket of "${exp.name}"`).toBe(exp.category)
      // Nothing-dropped: every original note key/value survives. The backend may
      // ADD an /ApEinfo_fwdcolor note (the re-homed color) — a gain, not a loss.
      expect(
        notesDropped(exp.notes, re!.notes),
        `notes of "${exp.name}" dropped a key/value (re=${JSON.stringify(re!.notes)})`,
      ).toBe(false)
      for (const [k, v] of Object.entries(exp.notes)) {
        expect(re!.notes[k], `note "${k}" of "${exp.name}"`).toEqual(v)
      }
    }
  })

  it('keeps the origin-spanning feature wrapping the origin (start > end)', () => {
    const spanning = denseExpected.features.find((f) => f.originSpanning)!
    const re = backendMap.get(spanning.name)
    expect(re, 'origin-spanning feature lost through backend').toBeDefined()
    expect(re!.start).toBe(spanning.start)
    expect(re!.end).toBe(spanning.end)
    expect(re!.start).toBeGreaterThan(re!.end)
  })

  it('keeps primers in the primers bucket (not demoted to features)', () => {
    for (const p of denseExpected.primers) {
      const re = backendMap.get(p.name)
      expect(re, `primer "${p.name}" lost through backend`).toBeDefined()
      expect(re!.category).toBe('primers')
      expect(re!.type).toBe('primer_bind')
    }
  })

  it('SPECIFICALLY re-homes color: the CDS reopens with feat.color === "#FF0000"', () => {
    // The concrete SAVE-03 win: the backend wrote /color (+ /ApEinfo_fwdcolor),
    // so genbankToJson remaps it back to feat.color — the exact gap OVE's own
    // exporter left open (it only kept /ApEinfo_fwdcolor in notes).
    const cds = backendMap.get('Encodes reporter protein')
    expect(cds, 'CDS lost through backend').toBeDefined()
    expect(cds!.color).toBe('#FF0000')
  })

  it('records zero drops through the authoritative path (colors included) — GATE GREEN', () => {
    expect(
      backendDrops,
      `authoritative-path losses: ${backendDrops.join(', ')}`,
    ).toHaveLength(0)
  })
})
