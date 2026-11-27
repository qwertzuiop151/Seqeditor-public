// Drift guard for issue #135 — "rightclick create primer makes the primer with category primer_bind".
//
// Our own creator writes PCR_primer (src/editor/primerActions.ts, the rule from issue #35). What
// downgraded it was the step AFTER: issue #34/#64 opens OVE's OWN annotation dialog on the fresh
// primer so the name is typed into the real popup, and that dialog's submit handler used to write
//
//     annotationTypePlural === "primers" ? { type: "primer_bind" } : {}
//
// UNCONDITIONALLY, i.e. it overwrote a type that was already there. The reach is wider than the
// report: EDITING an existing PCR_primer (double-click, OK) downgraded it too, and the file
// inherited the downgrade — preservePrimerTypesForExport (io/exportSequence.ts) only routes a
// NON-primer_bind through the features bucket, so a downgraded one is written as primer_bind.
//
// The patch keeps the dialog's intent for a primer that has NO type (OVE's own "Create > New
// Primer" still lands on primer_bind) and only stops it overruling one that has.
//
// The bundle assertion is the one that matters: a checked-in patch node_modules never received is
// this project's standing footgun (see seqview/rowSpacerHeight.test.ts, same shape).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')

// The submit handler's primer branch, as it appears in the OVE bundle (and, prefixed with +/-, in
// the patch). Matched loosely on whitespace so a re-minification with different spacing still hits.
const PRIMER_BRANCH = /annotationTypePlural === "primers" \? \{ type: ([^}]*?) \} : \{\}/

function primerTypeExpression(js: string): string | null {
  const m = PRIMER_BRANCH.exec(js)
  return m ? m[1].trim() : null
}

describe('the annotation dialog must not overwrite a primer type it was given', () => {
  it('the OVE fork source defaults instead of overriding', () => {
    // since 2026-10-26 the change lives in the fork's source itself (vendor/ove), not in a patch file
    expect(primerTypeExpression(readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8'))).toBe('updatedData.type || "primer_bind"')
  })

  it('the INSTALLED OVE bundle defaults instead of overriding (catches an unapplied patch)', () => {
    const bundle = resolve(root, 'node_modules/@teselagen/ove/index.es.js')
    if (!existsSync(bundle)) return // dependency-free checkout: the patch assertion above stands
    expect(primerTypeExpression(readFileSync(bundle, 'utf8'))).toBe(
      'updatedData.type || "primer_bind"',
    )
  })

  it('our own creator still writes PCR_primer, which is what the dialog must now preserve', () => {
    const src = readFileSync(resolve(root, 'src/editor/primerActions.ts'), 'utf8')
    expect(src).toContain("type: 'PCR_primer'")
    expect(src).not.toContain("type: 'primer_bind'")
  })
})
