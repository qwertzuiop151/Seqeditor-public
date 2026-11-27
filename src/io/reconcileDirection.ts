// One statement of a feature's direction in the exported file — issue #88, second half.
//
// 2026-08-01: the orientation belongs IN THE FILE, and opened in SnapGene it must look
// the same. Preserving what a file already says was the 2026-07-31 fidelity work. This is
// the other half: what a file must say after the user CHANGES an orientation in SeqEditor.
//
// A direction can reach the exported text by three different roads, and before this they could
// contradict each other (measured, not feared):
//   1. `feat.arrowheadType` — what OVE's annotation dialog writes (TOP / BOTTOM / NONE / BOTH).
//      jsonToGenbank turns BOTH and NONE into /direction and writes nothing for TOP/BOTTOM.
//   2. `feat.notes.direction` — the INSDC qualifier, put back at LOAD time by
//      restoreDroppedQualifiers because the parser drops LEFT and RIGHT on the floor.
//   3. `direction: X` INSIDE a /note value — SnapGene's own convention, 218 occurrences in the
//      corpus on this machine, which the parser never touches.
//
// The failure this fixes: a file says /direction=LEFT, so road 2 restores that note at load; the
// user then sets the feature to "no direction", which sets road 1 to NONE. The export wrote BOTH
// lines — /direction="LEFT" AND /direction="NONE" — and a reader takes the first. The change was
// invisible in SnapGene while looking applied in SeqEditor.
//
// Rule: when the user's dialog has spoken (arrowheadType is set), it OVERRULES the other two, and
// all three are made to say the same thing. When it has not, nothing here touches the feature at
// all — an untouched file must round-trip byte for byte, which is what the corpus measures.

/** The dialog's four values. TOP/BOTTOM mean "one arrowhead, along the strand" = the default. */
const ARROWHEAD_TO_QUALIFIER: Record<string, string | null> = {
  BOTH: 'BOTH',
  NONE: 'NONE',
  TOP: null, // unidirectional: the strand already says it, so no qualifier at all
  BOTTOM: null,
}

/** Rewrite (or drop) a `direction: X` segment inside one SnapGene-style note value. */
export function retargetDirectionInNote(value: string, qualifier: string | null): string {
  if (!/(?:^|;)\s*direction\s*:/i.test(value)) return value
  const segments = value.split(';')
  const kept: string[] = []
  let replaced = false
  for (const seg of segments) {
    if (/^\s*direction\s*:/i.test(seg)) {
      if (qualifier === null) continue // unidirectional — the segment goes away with the arrowhead
      if (replaced) continue // a second one would contradict the first
      kept.push(seg.replace(/(^\s*direction\s*:\s*)([A-Za-z]+)/i, `$1${qualifier}`))
      replaced = true
      continue
    }
    kept.push(seg)
  }
  // Preserve the original separator style ("a; b"), and never return an empty note value — a note
  // that consisted only of a direction is dropped by the caller instead.
  return kept.join(';').trim()
}

interface DirectionBearer {
  arrowheadType?: unknown
  notes?: Record<string, unknown>
}

/**
 * Make every statement of direction agree with `arrowheadType`, for the features that have one.
 * MUTATES the features it is given — call it on the export copy, never on the live store.
 * Returns how many features were reconciled (for tests and for the fidelity harness).
 */
export function reconcileDirection(features: DirectionBearer[]): number {
  let touched = 0
  for (const f of features) {
    const arrowhead = String(f?.arrowheadType ?? '').toUpperCase()
    if (!(arrowhead in ARROWHEAD_TO_QUALIFIER)) continue // no dialog value: leave the feature alone
    const qualifier = ARROWHEAD_TO_QUALIFIER[arrowhead]
    const notes = f.notes
    if (!notes) continue
    let changed = false

    // Road 2: the standalone /direction qualifier. jsonToGenbank writes its own from arrowheadType,
    // so keeping this one can only duplicate or contradict it.
    if (notes.direction !== undefined) {
      delete notes.direction
      changed = true
    }

    // Road 3: SnapGene's `direction:` inside a note value.
    const raw = notes.note
    if (raw !== undefined) {
      const values = (Array.isArray(raw) ? raw : [raw]).map((v) => String(v))
      const rewritten = values.map((v) => retargetDirectionInNote(v, qualifier)).filter((v) => v.length > 0)
      if (rewritten.length !== values.length || rewritten.some((v, i) => v !== values[i])) {
        if (rewritten.length === 0) delete notes.note
        else notes.note = Array.isArray(raw) ? rewritten : rewritten[0]
        changed = true
      }
    }
    if (changed) touched++
  }
  return touched
}
