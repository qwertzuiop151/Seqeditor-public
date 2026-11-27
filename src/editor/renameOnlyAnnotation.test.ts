// The offer of a rename for one bar of a read-only view, and the fork's dialog that takes it. The offer is matched on the bar's id AND name (the
// dialog's initial values), so a dialog opened on any other annotation is never rewired; a withdrawn offer matches nothing. The dialog is a class
// component the node environment cannot mount: the patch is read from the fork source and from the bundle the app loads, the behaviour is measured
// in the packaged build.
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { offerRename, renameOfferFor, withdrawRename } from './renameOnlyAnnotation'

afterEach(() => withdrawRename())

describe('the rename offer', () => {
  it('is found for the bar it was made for, by id and name, and for no other', () => {
    const seen: string[] = []
    offerRename({ id: 'f1', name: 'Primer 1', onRename: (n) => seen.push(n) })
    renameOfferFor({ id: 'f1', name: 'Primer 1' })?.('oDC311')
    expect(seen).toEqual(['oDC311'])
    expect(renameOfferFor({ id: 'f2', name: 'Primer 1' })).toBeUndefined()
    expect(renameOfferFor({ id: 'f1', name: 'Primer 2' })).toBeUndefined()
    expect(renameOfferFor(undefined)).toBeUndefined()
    expect(renameOfferFor(null)).toBeUndefined()
  })

  it('a newer offer replaces the earlier one, and a withdrawn offer matches nothing', () => {
    offerRename({ id: 'f1', name: 'a', onRename: () => {} })
    offerRename({ id: 'f2', name: 'b', onRename: () => {} })
    expect(renameOfferFor({ id: 'f1', name: 'a' })).toBeUndefined()
    expect(renameOfferFor({ id: 'f2', name: 'b' })).toBeDefined()
    withdrawRename()
    expect(renameOfferFor({ id: 'f2', name: 'b' })).toBeUndefined()
  })
})

const root = resolve(__dirname, '../..')
describe.each([
  ['the fork source', readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')],
  ['the bundle the app loads', readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')],
])('the Edit Feature dialog of a read-only view takes a rename: %s', (_name, src) => {
  it('asks the host only while the editor is read-only, and only that', () => {
    expect(src).toMatch(/const renameOnly = readOnly2 === true && typeof window !== "undefined" && typeof window\.__seqEditorRenameOnlyAnnotation === "function" \? window\.__seqEditorRenameOnlyAnnotation\(this\.props\.initialValues\) : void 0/)
  })

  it('the Name field and Save are live with an offer and nothing else is; Save hands the name over instead of writing the annotation', () => {
    expect(src).toMatch(/disabled: readOnly2 && !renameOnly,\s+inlineLabel: true,\s+tooltipError: true,\s+autoFocus: true,\s+placeholder: "Untitled Annotation"/)
    expect(src).toMatch(/disabled: this\.props\.readOnly && !renameOnly,\s+intent: Intent\.PRIMARY/)
    expect(src).toMatch(/if \(renameOnly\) \{\s+renameOnly\(data\.name\);\s+hideModal\(\);\s+return;\s+\}\s+let updatedData;/)
    // every other field keeps following the editor's own flag
    expect(src.match(/disabled: this\.props\.readOnly,/g)?.length).toBeGreaterThanOrEqual(5)
  })
})

describe('the app installs the bridge and the fork documents the patch', () => {
  it('main.tsx installs it, FORK.md lists it', () => {
    expect(readFileSync(resolve(root, 'src/main.tsx'), 'utf8')).toMatch(/^installRenameOnlyBridge\(\)/m)
    expect(readFileSync(resolve(root, 'vendor/ove/FORK.md'), 'utf8')).toContain('__seqEditorRenameOnlyAnnotation')
  })
})
