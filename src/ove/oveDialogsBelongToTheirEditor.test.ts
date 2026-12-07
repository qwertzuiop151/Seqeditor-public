// Drift guard and logic test for issue #233 (the dialogs of two construct windows open at the same time). OVE kept ONE dialog for the whole page
// (`dialogHolder.dialogType`, `.props`, `.editorName` ...), so while an Edit Feature dialog was open anywhere, hidden behind a maximized window as
// well, a double click in any other construct opened nothing and said nothing; closing one window or saving one dialog took the dialog of every
// window away; and the annotation dialogs shared one form name, so two open ones shared their values and the preview selection of the maps. The
// fork now keeps a slot per EDITOR (`dialogHolder.byEditor`), names the form of an annotation dialog after its editor and lets Enter save the dialog
// that holds the keyboard focus. The holder is extracted from the fork and RUN here; the connected components cannot be mounted in the node
// environment, so their lines are read from the source. Live gate: dev/harness/annotation-dialogs-of-two-windows-open-at-once-with-stall-guard.mjs.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const fork = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
const linked = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')

/** The holder of the dialogs and its functions, from `const dialogHolder` up to the function that opens the annotation dialog. */
function holderSource(src: string): string {
  const from = src.indexOf('const dialogHolder = {};')
  const to = src.indexOf('function showAddOrEditAnnotationDialog(')
  if (from < 0 || to < from) throw new Error('the holder of the dialogs is not where this test expects it')
  return src.slice(from, to)
}

interface Slot {
  dialogType?: string
  props?: { id: string }
  overrideName?: string
  CustomModalComponent?: unknown
  setUniqKeyToForceRerender?: (key?: string) => void
}
interface Holder {
  dialogHolder: { byEditor: Record<string, Slot>; shownLast: string[]; setUniqKeyToForceRerender?: (key?: string) => void }
  showDialog: (o: { ModalComponent?: unknown; dialogType?: string; props?: { id: string; editorName?: string }; overrideName?: string }) => void
  hideDialog: (slotKey?: unknown) => void
  seqEditorHideDialogOf: (slotKey: string) => () => void
  seqEditorAnnotationDialogOpenIn: (editorName?: string) => boolean
  seqEditorAnnotationDialogFormName: (formName: string, editorName?: string) => string
  seqEditorEditorOfNextDialog: (props?: { editorName?: string }) => string | undefined
}
interface World {
  focusInEditor: string | null
  front: string | null
}

/** The holder run against a page where the keyboard focus is in `world.focusInEditor` (an editor name, or none) and the app names `world.front`. */
function loadHolder(world: World): Holder {
  const document = {
    get activeElement() {
      return world.focusInEditor ? { closest: () => ({ className: 'veEditor ' + world.focusInEditor + ' ' }) } : null
    },
  }
  const window = { __seqEditorFrontEditorName: () => world.front }
  let n = 0
  const uuid = () => 'key' + ++n
  const body = holderSource(fork) + '; return { dialogHolder, showDialog, hideDialog, seqEditorHideDialogOf, seqEditorAnnotationDialogOpenIn, seqEditorAnnotationDialogFormName, seqEditorEditorOfNextDialog }'
  const __name = <T>(fn: T) => fn // the bundle's keep-names helper
  return new Function('uuid', 'document', 'window', '__name', body)(uuid, document, window, __name) as Holder
}

const FEATURE = 'AddOrEditFeatureDialog'
const PRIMER = 'AddOrEditPrimerDialog'

describe('every editor has its own dialog (issue #233)', () => {
  it('an Edit Feature dialog in one editor and one in another are open at the same time, each with its own props', () => {
    const world: World = { focusInEditor: 'doc-1', front: 'doc-1' }
    const h = loadHolder(world)
    h.showDialog({ dialogType: FEATURE, props: { id: 'in-1' } })
    world.focusInEditor = 'doc-2'
    h.showDialog({ dialogType: FEATURE, props: { id: 'in-2' } })
    expect(h.dialogHolder.byEditor['doc-1'].props).toEqual({ id: 'in-1' })
    expect(h.dialogHolder.byEditor['doc-2'].props).toEqual({ id: 'in-2' })
    expect(h.seqEditorAnnotationDialogOpenIn('doc-1')).toBe(true)
    expect(h.seqEditorAnnotationDialogOpenIn('doc-2')).toBe(true)
    expect(h.seqEditorAnnotationDialogOpenIn('doc-3')).toBe(false)
  })

  it('the refusal of a second annotation dialog is per editor: the editor with an open one refuses, another editor does not', () => {
    const world: World = { focusInEditor: 'doc-1', front: null }
    const h = loadHolder(world)
    h.showDialog({ dialogType: PRIMER, props: { id: 'p' } })
    expect(h.seqEditorAnnotationDialogOpenIn(h.seqEditorEditorOfNextDialog())).toBe(true) // a double click in doc-1: silent, as before
    world.focusInEditor = 'doc-2'
    expect(h.seqEditorAnnotationDialogOpenIn(h.seqEditorEditorOfNextDialog())).toBe(false) // a double click in doc-2 opens its dialog
  })

  it('a dialog that is not an annotation dialog does not count for the refusal', () => {
    const h = loadHolder({ focusInEditor: 'doc-1', front: null })
    h.showDialog({ dialogType: 'GoToDialog', props: { id: 'g' } })
    expect(h.seqEditorAnnotationDialogOpenIn('doc-1')).toBe(false)
  })

  it('hiding the dialog of one editor leaves the other, and wakes only the window it belongs to', () => {
    const world: World = { focusInEditor: 'doc-1', front: null }
    const h = loadHolder(world)
    const woken: string[] = []
    h.dialogHolder.byEditor['doc-1'] = { setUniqKeyToForceRerender: () => woken.push('doc-1') }
    h.dialogHolder.byEditor['doc-2'] = { setUniqKeyToForceRerender: () => woken.push('doc-2') }
    h.showDialog({ dialogType: FEATURE, props: { id: 'in-1' } })
    world.focusInEditor = 'doc-2'
    h.showDialog({ dialogType: FEATURE, props: { id: 'in-2' } })
    expect(woken).toEqual(['doc-1', 'doc-2'])
    h.seqEditorHideDialogOf('doc-1')()
    expect(h.dialogHolder.byEditor['doc-1'].dialogType).toBeUndefined()
    expect(h.dialogHolder.byEditor['doc-1'].props).toBeUndefined()
    expect(h.dialogHolder.byEditor['doc-2'].dialogType).toBe(FEATURE)
    expect(h.dialogHolder.byEditor['doc-2'].props).toEqual({ id: 'in-2' })
    expect(woken).toEqual(['doc-1', 'doc-2', 'doc-1'])
    expect(h.seqEditorAnnotationDialogOpenIn('doc-1')).toBe(false)
    expect(h.seqEditorAnnotationDialogOpenIn('doc-2')).toBe(true)
  })

  it('a second dialog in the SAME editor replaces the first, as the single dialog did', () => {
    const h = loadHolder({ focusInEditor: 'doc-1', front: null })
    h.showDialog({ dialogType: FEATURE, props: { id: 'a' } })
    h.showDialog({ dialogType: 'GoToDialog', props: { id: 'b' } })
    expect(h.dialogHolder.byEditor['doc-1'].dialogType).toBe('GoToDialog')
    expect(h.dialogHolder.byEditor['doc-1'].props).toEqual({ id: 'b' })
  })

  it('hideDialog() without a slot, which OVE\'s own dialogs call, closes the dialog shown last and only that', () => {
    const world: World = { focusInEditor: 'doc-1', front: null }
    const h = loadHolder(world)
    h.showDialog({ dialogType: FEATURE, props: { id: 'in-1' } })
    world.focusInEditor = 'doc-2'
    h.showDialog({ dialogType: 'PrintDialog', props: { id: 'print' } })
    h.hideDialog()
    expect(h.dialogHolder.byEditor['doc-2'].dialogType).toBeUndefined()
    expect(h.dialogHolder.byEditor['doc-1'].dialogType).toBe(FEATURE)
    h.hideDialog({ type: 'click' }) // an event object is no slot: the dialog shown last goes again
    expect(h.dialogHolder.byEditor['doc-1'].dialogType).toBeUndefined()
    h.hideDialog() // nothing is open: nothing happens
  })

  it('a dialog opened while no editor has the focus belongs to the FRONT window the app names (issues #160/#161), not to the last window opened', () => {
    const h = loadHolder({ focusInEditor: null, front: 'doc-5' })
    h.showDialog({ dialogType: FEATURE, props: { id: 'from-the-find-bar' } })
    expect(h.dialogHolder.byEditor['doc-5'].props).toEqual({ id: 'from-the-find-bar' })
    expect(h.dialogHolder.byEditor['(no editor)']).toBeUndefined()
  })

  it('the keyboard focus outranks the name the caller gave, and the caller\'s name outranks the front window', () => {
    const world: World = { focusInEditor: 'doc-1', front: 'doc-9' }
    const h = loadHolder(world)
    expect(h.seqEditorEditorOfNextDialog({ editorName: 'doc-2' })).toBe('doc-1')
    world.focusInEditor = null
    expect(h.seqEditorEditorOfNextDialog({ editorName: 'doc-2' })).toBe('doc-2')
    expect(h.seqEditorEditorOfNextDialog()).toBe('doc-9')
  })

  it('with no editor to name at all the dialog is kept for every window to show, and wakes the last window mounted, as before', () => {
    const h = loadHolder({ focusInEditor: null, front: null })
    const woken: string[] = []
    h.dialogHolder.setUniqKeyToForceRerender = () => woken.push('last mounted')
    h.showDialog({ dialogType: 'GoToDialog', props: { id: 'nobody' } })
    expect(h.dialogHolder.byEditor['(no editor)'].props).toEqual({ id: 'nobody' })
    h.hideDialog()
    expect(h.dialogHolder.byEditor['(no editor)'].dialogType).toBeUndefined()
    expect(woken).toEqual(['last mounted', 'last mounted'])
  })

  it('the function a dialog gets as hideDialog is the same one each time, so a dialog that depends on it is not rebuilt', () => {
    const h = loadHolder({ focusInEditor: null, front: null })
    expect(h.seqEditorHideDialogOf('doc-1')).toBe(h.seqEditorHideDialogOf('doc-1'))
    expect(h.seqEditorHideDialogOf('doc-1')).not.toBe(h.seqEditorHideDialogOf('doc-2'))
  })

  it('the form of an annotation dialog is named after its editor: two open dialogs of one kind never share a form', () => {
    const h = loadHolder({ focusInEditor: null, front: null })
    const a = h.seqEditorAnnotationDialogFormName(FEATURE, 'doc-1')
    const b = h.seqEditorAnnotationDialogFormName(FEATURE, 'doc-2')
    expect(a).not.toBe(b)
    expect(a).toBe(h.seqEditorAnnotationDialogFormName(FEATURE, 'doc-1'))
    expect(h.seqEditorAnnotationDialogFormName(FEATURE, 'doc-1')).not.toBe(h.seqEditorAnnotationDialogFormName(PRIMER, 'doc-1'))
    expect(a).not.toMatch(/[.[\]]/) // redux-form reads a form name as a path: a dot or a bracket would split it
  })
})

describe.each([
  ['the fork source', fork],
  ['the bundle the app loads', linked],
])('the components read the dialog of THEIR editor: %s', (_name, src) => {
  it('no field of the old single dialog is left on the holder', () => {
    expect(src).not.toMatch(/dialogHolder\.(dialogType|editorName|CustomModalComponent|overrideName|props)\b/)
  })

  it('the refusal of a second annotation dialog asks about the editor the new one would belong to', () => {
    const at = src.indexOf('function showAddOrEditAnnotationDialog(')
    expect(src.slice(at, at + 400)).toMatch(/if \(seqEditorAnnotationDialogOpenIn\(seqEditorEditorOfNextDialog\(\)\)\) \{\s*return;/)
  })

  it('the clean-up of an editor\'s GlobalDialog closes ITS dialog, not the dialog of every window', () => {
    const at = src.indexOf('function GlobalDialog(')
    const block = src.slice(at, src.indexOf('__name(GlobalDialog', at))
    expect(block).toMatch(/hideDialog\(slotKey\)/)
    expect(block).not.toMatch(/hideDialog\(\);/)
  })

  it('an editor shows its own dialog first, and a dialog that belongs to no editor otherwise', () => {
    const at = src.indexOf('function GlobalDialog(')
    const block = src.slice(at, src.indexOf('__name(GlobalDialog', at))
    expect(block).toMatch(/dialogHolder\.byEditor\[editorName\]/)
    expect(block).toMatch(/dialogHolder\.byEditor\[noEditorSlot\]/)
    expect(block).toMatch(/hideDialog: hideThis,\s*hideModal: hideThis/)
  })

  it('the annotation dialogs are redux-form forms named after their editor', () => {
    const at = src.indexOf('const AddOrEditAnnotationDialog$1 = ')
    const block = src.slice(at, src.indexOf('}, "AddOrEditAnnotationDialog$1")', at))
    expect(at).toBeGreaterThan(0)
    expect(block).toMatch(/withProps\(\(\{ editorName \}\) => \(\{ form: seqEditorAnnotationDialogFormName\(formName, editorName\) \}\)\)/)
    expect(block.indexOf('seqEditorAnnotationDialogFormName')).toBeLessThan(block.indexOf('reduxForm({'))
  })

  it('a draggable dialog is as tall as ITS OWN body, not as the first dialog in the page', () => {
    const at = src.indexOf('const _ResizableDraggableDialog = ')
    const block = src.slice(at, src.indexOf('__name(_ResizableDraggableDialog', at))
    expect(at).toBeGreaterThan(0)
    expect(block).toMatch(/heightToUse = \(this\.containerEl && this\.containerEl\.querySelector\("\.bp3-dialog-body"\) \|\| \{\}\)\.scrollHeight;/)
    expect(block).not.toMatch(/document\.querySelector\("\.bp3-dialog-body"\)/)
  })

  it('Enter saves the dialog that holds the keyboard focus, and only that one', () => {
    const at = src.indexOf('const wrapDialog = ')
    const block = src.slice(at, src.indexOf('const _b2 = props', at))
    // read from the TARGET of the key press: the dialog that answers first closes at once, and the next handler of the same press finds the focus on the body
    expect(block).toMatch(/onKeyDown: \/\* @__PURE__ \*\/ __name\(\(keyEvent\) => \{/)
    expect(block).toMatch(/const focusedDialog = \(keyEvent && keyEvent\.target && keyEvent\.target\.closest \? keyEvent\.target : document\.activeElement\)\.closest\("\.bp3-dialog-container"\);/)
    expect(block).toMatch(/if \(focusedDialog\) \{\s*if \(focusedDialog === parentEl\) triggerClick\(\);\s*return;/)
    // the rule for a focus outside every dialog (the top-most dialog answers) is still there
    expect(block).toMatch(/const topMostDialog = dialogs\[numDialogs - 1\];/)
  })
})
