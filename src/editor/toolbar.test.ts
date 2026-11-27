// Unit tests for the OVE menu prune + tool list.
//
// Single top bar (author request 2026-07-12):
//   • OVE's toolbar-icon row is hidden entirely  → focusedToolList = []
//   • Menu bar keeps the native Edit + Tools menus, drops File + Help, and drops
//     native View (our custom <ViewMenu> replaces it). Final order = [Edit, Tools].
//     BL-24: the Edit menu's lossy `reverseComplementSelection` is pruned (it drops
//     boundary-crossing features); the feature-preserving replacement lives in the
//     selection right-click. Everything else in Edit is kept.
// BL-07 / BL-18 File-menu logic and the View prune are retained as the exported
// `filterFileMenu` / `filterViewMenu` helpers (unit-tested directly below) so
// they survive if File / native View are ever reinstated.
//
// menuFilter receives OVE's RAW menuDef: top items carry `.text`; submenu
// entries are bare strings (command shortcuts / the "--" divider) OR objects
// with a `cmd`/`text`. The fixtures below mirror the exact shape of the real
// menuDef (verified against node_modules/@teselagen/ove/index.es.js) so the
// transform is exercised on realistic input.
import { describe, expect, it } from 'vitest'
import { focusedToolList, menuFilter, filterFileMenu, filterViewMenu, filterEditMenu, filterToolsMenu } from './toolbar'

// A trimmed copy of OVE's real File submenu (order + divider placement matches
// the bundle: "--", { cmd: "toggleReadOnlyMode" }, "--", "importSequence", ...).
function makeFileMenu() {
  return {
    text: 'File',
    submenu: [
      { cmd: 'newSequence' },
      'renameSequence',
      'saveSequence',
      'saveSequenceAs',
      'deleteSequence',
      'duplicateSequence',
      '--',
      { cmd: 'toggleReadOnlyMode', shouldDismissPopover: false },
      '--',
      'importSequence',
      {
        text: 'Export Sequence',
        submenu: [
          { cmd: 'exportSequenceAsGenbank' },
          { cmd: 'exportDNASequenceAsFasta' },
          { cmd: 'exportProteinSequenceAsFasta' },
          { cmd: 'exportSequenceAsTeselagenJson' },
        ],
      },
      '--',
      { text: 'Print', cmd: 'print' },
    ],
  }
}

// The full top-level menu, in OVE's native order [File, Edit, View, Tools, Help].
function makeMenuDef() {
  return [
    makeFileMenu(),
    {
      text: 'Edit',
      submenu: [
        'cut',
        'copy',
        'paste',
        '--',
        'reverseComplementSelection',
        'reverseComplementEntireSequence',
      ],
    },
    {
      text: 'View',
      submenu: [
        { cmd: 'showAll' },
        { cmd: 'hideAll' },
        { cmd: 'toggleChromatogram', submenu: [{ cmd: 'toggleChromatogram' }] },
        { cmd: 'toggleWarnings' },
        { cmd: 'toggleAssemblyPieces' },
        { cmd: 'toggleLineageAnnotations' },
        { cmd: 'toggleFeatures' },
        { cmd: 'togglePrimers' },
      ],
    },
    {
      text: 'Tools',
      submenu: [
        'openFilterCutsites',
        'restrictionEnzymesManager',
        'openCreateCustomEnzyme',
        'simulateDigestion',
        'simulatePCR',
        { text: 'Remove Duplicates', submenu: ['showRemoveDuplicatesDialogFeatures'] },
        'autoAnnotate',
      ],
    },
    { text: 'Help', submenu: ['about'] },
  ]
}

const cmds = (submenu: any[]) =>
  submenu.map((i) => (typeof i === 'string' ? i : (i.cmd ?? i.text)))

describe('menuFilter — single-bar top level (full Edit + Tools)', () => {
  it('drops File, View and Help entirely', () => {
    const out = menuFilter(makeMenuDef())
    expect(out.find((t: any) => t.text === 'File')).toBeUndefined()
    expect(out.find((t: any) => t.text === 'View')).toBeUndefined()
    expect(out.find((t: any) => t.text === 'Help')).toBeUndefined()
  })

  it('keeps Edit as a bare "Edit" top item (no relabel)', () => {
    const out = menuFilter(makeMenuDef())
    expect(out.find((t: any) => t.text === 'Edit')).toBeDefined()
    expect(out.find((t: any) => t.text === 'More')).toBeUndefined()
  })

  it('keeps only Edit as a native menu (FB-6: Tools removed too)', () => {
    const out = menuFilter(makeMenuDef())
    expect(out.map((t: any) => t.text)).toEqual(['Edit'])
  })

  it('BL-24: Edit drops the lossy reverseComplementSelection but keeps whole-seq revcomp + cut/copy/paste', () => {
    const edit = menuFilter(makeMenuDef()).find((t: any) => t.text === 'Edit')
    const c = cmds(edit.submenu)
    // The feature-dropping selection revcomp is gone (offered feature-preserving in right-click)…
    expect(c).not.toContain('reverseComplementSelection')
    // …the lossless whole-sequence revcomp and the rest of Edit stay.
    expect(c).toContain('reverseComplementEntireSequence')
    expect(c).toContain('cut')
    expect(c).toContain('copy')
    expect(c).toContain('paste')
  })

  it('FB-6: the Tools menu is dropped entirely (enzyme workflow lives in our EnzymePanel)', () => {
    const out = menuFilter(makeMenuDef())
    expect(out.find((t: any) => t.text === 'Tools')).toBeUndefined()
  })
})

// filterViewMenu is no longer wired into the live menu (native View is dropped
// in favour of our custom <ViewMenu>), but its BL-07 prune logic is retained and
// exercised directly so it stays correct if native View is ever reinstated.
describe('filterViewMenu — retained BL-07 logic (direct)', () => {
  const viewFixture = () => makeMenuDef().find((t: any) => t.text === 'View')

  it('removes Assembly Pieces / Lineage Annotations', () => {
    const c = cmds(filterViewMenu(viewFixture()).submenu)
    expect(c).not.toContain('toggleAssemblyPieces')
    expect(c).not.toContain('toggleLineageAnnotations')
  })

  // ASSERTION REVISED WITH THE REQUIREMENT. Until 2026-08-16 this expected
  // toggleChromatogram to be REMOVED — right while the app could not open a trace file, wrong the
  // moment `.ab1` joined SEQUENCE_EXTS. Inverted rather than deleted, so nobody prunes it again as
  // "sequencing-only".
  it('KEEPS Chromatogram — .ab1 files open here since 2026-08-16', () => {
    const c = cmds(filterViewMenu(viewFixture()).submenu)
    expect(c).toContain('toggleChromatogram')
  })

  it('keeps the plasmid-relevant View toggles', () => {
    const c = cmds(filterViewMenu(viewFixture()).submenu)
    expect(c).toEqual(['showAll', 'hideAll', 'toggleChromatogram', 'toggleWarnings', 'toggleFeatures', 'togglePrimers'])
  })
})

// filterEditMenu (BL-24) is wired live via menuFilter; also exercised directly here.
describe('filterEditMenu — BL-24 lossy revcomp prune (direct)', () => {
  const editFixture = () => makeMenuDef().find((t: any) => t.text === 'Edit')

  it('removes reverseComplementSelection, keeps everything else (incl. the still-valid divider)', () => {
    const c = cmds(filterEditMenu(editFixture()).submenu)
    expect(c).not.toContain('reverseComplementSelection')
    // The "--" stays: reverseComplementEntireSequence still follows it, so it is neither
    // trailing nor doubled — it keeps the cut/copy/paste vs revcomp visual grouping.
    expect(c).toEqual(['cut', 'copy', 'paste', '--', 'reverseComplementEntireSequence'])
  })

  it('does not leave a trailing/doubled divider when the pruned cmd sat after one', () => {
    // ['a','--','reverseComplementSelection'] → the pruned cmd was the last item after a
    // divider; tidyDividers must drop the now-trailing "--".
    const pruned = filterEditMenu({ text: 'Edit', submenu: ['a', '--', 'reverseComplementSelection'] })
    expect(pruned.submenu).toEqual(['a'])
  })
})

// filterToolsMenu (audit 2026-07-14) is wired live via menuFilter; also direct here.
describe('filterToolsMenu — prune destructive/irrelevant native Tools items (direct)', () => {
  const toolsFixture = () => makeMenuDef().find((t: any) => t.text === 'Tools')

  it('removes Remove Duplicates + Simulate Digestion, keeps the enzyme tools + auto-annotate', () => {
    const c = cmds(filterToolsMenu(toolsFixture()).submenu)
    expect(c).not.toContain('Remove Duplicates')
    expect(c).not.toContain('simulateDigestion')
    expect(c).toContain('restrictionEnzymesManager')
    expect(c).toContain('openFilterCutsites')
    expect(c).toContain('autoAnnotate')
  })

  it('removes OVE’s own PCR simulation too', () => {
    // CHANGED with the requirement (2026-07-27). This used to assert simulatePCR was KEPT.
    // A better script exists: src/tools/pcr is verified against a reference, finds every
    // binding site and handles an origin-spanning product. The same day OVE's PCR button was taken
    // out of the Properties -> Primers footer; leaving the menu entry would have kept the second
    // tool one click away, which is not a removal.
    expect(cmds(filterToolsMenu(toolsFixture()).submenu)).not.toContain('simulatePCR')
  })
})

// filterFileMenu is no longer wired into the live menu (File is dropped), but the
// BL-07 (lossy GenBank) + BL-18 (read-only toggle) pruning logic is retained and
// exercised directly so it stays correct if File is ever reinstated.
describe('filterFileMenu — retained BL-07 / BL-18 logic (direct)', () => {
  it('BL-18: removes the toggleReadOnlyMode item', () => {
    const file = filterFileMenu(makeFileMenu())
    expect(cmds(file.submenu)).not.toContain('toggleReadOnlyMode')
  })

  it('BL-18: collapses the doubled divider left by removing the toggle', () => {
    const items = filterFileMenu(makeFileMenu()).submenu
    expect(items[0]).not.toBe('--')
    expect(items[items.length - 1]).not.toBe('--')
    for (let i = 1; i < items.length; i++) {
      expect(items[i] === '--' && items[i - 1] === '--').toBe(false)
    }
  })

  it('BL-07: removes the lossy GenBank exporter from Export Sequence', () => {
    const file = filterFileMenu(makeFileMenu())
    const exportItem = file.submenu.find((i: any) => i?.text === 'Export Sequence')
    expect(cmds(exportItem.submenu)).not.toContain('exportSequenceAsGenbank')
    expect(cmds(exportItem.submenu)).toEqual([
      'exportDNASequenceAsFasta',
      'exportProteinSequenceAsFasta',
      'exportSequenceAsTeselagenJson',
    ])
  })

  it('keeps the other File items (Save/Import/Print) intact', () => {
    const c = cmds(filterFileMenu(makeFileMenu()).submenu)
    expect(c).toContain('saveSequence')
    expect(c).toContain('importSequence')
    expect(c).toContain('print')
  })
})

describe('focusedToolList — empty (FB-29, 2026-07-16)', () => {
  it('is empty so the window chrome has NO tool icons (thinner top bar)', () => {
    // FB-29: the magnifier that used to live here was our own config, not OVE-native.
    // Find now lives in our <FindPopup> (Ctrl+F / Edit → Find), so the toolbar is empty.
    expect(focusedToolList).toEqual([])
  })
})

describe('filterEditMenu — FB-29 swaps native find for our FindPopup opener', () => {
  it('replaces the bare "find" command with a Find… item that opens our popup', () => {
    const out = filterEditMenu({ text: 'Edit', submenu: ['copy', '--', 'find', 'goTo'] })
    // OVE's native find (which needs the removed toolbar bar) is gone…
    expect(out.submenu).not.toContain('find')
    // …replaced by an object item with our own onClick (and the label "Find…").
    const findItem = out.submenu.find((i: any) => i && typeof i === 'object' && i.text === 'Find…')
    expect(findItem).toBeDefined()
    expect(typeof findItem.onClick).toBe('function')
    // goTo (independent OVE command) is untouched.
    expect(out.submenu).toContain('goTo')
  })
})
