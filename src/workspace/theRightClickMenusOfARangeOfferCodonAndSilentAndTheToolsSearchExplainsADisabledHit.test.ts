// UI prototype P10: Codon optimization and Silent mutations were reached only through the Tools menu (greyed without a selection, the hint at 10 px, Enter did nothing), the right-click menu
// of a feature offered neither, and the instruction of the Silent window ("Select an enzyme or enter a motif.") stood at the bottom, below the Sequence View, far from its field. Now: both modules are
// entries of the right-click menus of a selection, a feature and a part (the range is selected first and the Workspace runs the tool); the hint is 12 px; Enter on a hit that cannot run says why; the
// Silent instruction stands under its field. Source guards: the pane, the bar and the Workspace reach the OVE store, whose css the node tests cannot load.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RANGE_TOOL_MENU_ITEMS, RUN_TOOL_ON_RANGE_EVENT } from './topBarEvents'
import { SILENT_MUTATIONS_TOOL_ID } from '../tools/silent/cutSiteQuickPath'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')
const pane = read('DocPane.tsx')

describe('the right-click entries that start a module of the coding sequence on a range', () => {
  it('are Codon optimization, Silent mutations and RNA folding (a module that folds the range, 07.12.2026), opening a window (an ellipsis), each naming a tool that exists', () => {
    expect(RANGE_TOOL_MENU_ITEMS.map((m) => m.text)).toEqual(['Codon optimization…', 'Silent mutations…', 'RNA folding…'])
    expect(read('../tools/codon/codonTool.tsx')).toContain(`id: '${RANGE_TOOL_MENU_ITEMS[0].toolId}'`)
    expect(read('../tools/silent/silentTool.tsx')).toContain(`id: '${RANGE_TOOL_MENU_ITEMS[1].toolId}'`)
    expect(read('../tools/rnafold/rnaFoldTool.tsx')).toContain(`id: '${RANGE_TOOL_MENU_ITEMS[2].toolId}'`)
  })

  it('stand in the menu of a selection, a feature and a part, and not in the menu of a primer', () => {
    expect(pane).toMatch(/\.\.\.rangeToolItems\(\{ start, end \}\),/) // the selection menu
    expect(pane).toMatch(/withRangeToolItems\(withRegionPrimersItem\(withAssemblyItem\(withPcrItem\(withBlastItem\(/) // the feature menu
    expect(pane).toMatch(/withRangeToolItems\(withRegionPrimersItem\(withAssemblyItem\(withBlastItem\(\s*guardDeletes\(withoutUnsafeNativeItems\(items\), confirm, 'part'/) // the part menu
    const primerMenu = pane.slice(pane.indexOf('primerRightClicked:'), pane.indexOf('partRightClicked:'))
    expect(primerMenu).not.toContain('withRangeToolItems')
  })

  it('select the range first, through the one write path, then ask the Workspace to run the tool', () => {
    const run = pane.slice(pane.indexOf('const runToolOn = '), pane.indexOf('const rangeToolItems'))
    expect(run.indexOf('setMapSelection(range.start, range.end, editorName)')).toBeGreaterThan(-1)
    expect(run.indexOf('setMapSelection')).toBeLessThan(run.indexOf('RUN_TOOL_ON_RANGE_EVENT'))
    expect(RUN_TOOL_ON_RANGE_EVENT).toBe('seqeditor:run-tool-on-range')
  })

  it('the Workspace runs the tool of the event on the window it names, like the top bar does, and hands it the seed the gesture carried (none from a menu of a range)', () => {
    const ws = read('Workspace.tsx')
    expect(ws).toMatch(/window\.addEventListener\(RUN_TOOL_ON_RANGE_EVENT, onRunTool\)/)
    expect(ws).toMatch(/const tool = d && TOOL_REGISTRY\.find\(\(t\) => t\.id === d\.toolId\)\s*if \(tool\) void runToolRef\.current\(tool, \{ id: d\.editorName, seed: d\.seed \}\)/)
  })
})

// The menu of a CUT SITE (29.11.2026, his wish): "Remove site by silent mutation…" above OVE's "View Cut Site Properties", for a site inside a coding region (tools/silent/cutSiteQuickPath.ts holds the label and the
// rule, tested on coordinates in tools/silent/theCutSiteMenuOffers...test.ts; the entry itself was pressed in the hidden window on pDC011). The pane reaches the OVE store, so what is pinned here is its wiring.
describe('the right-click entry of a cut site that removes the site by a silent mutation', () => {
  const helper = pane.slice(pane.indexOf('const withSilentSiteItem = '), pane.indexOf('// "Add to Custom cloning"'))

  it('is the override of the cut site menu, and OVE\'s own entry follows it', () => {
    expect(pane).toMatch(/cutsiteRightClicked: \(items: unknown\[\], opts: \{ annotation\?: RightClickedCutsite \}\) => withSilentSiteItem\(items, opts\),/)
    expect(helper).toContain('[{ text: REMOVE_SITE_MENU_LABEL, onClick: run }, ...items]')
  })

  it('is offered by the one rule of cutSiteQuickPath.ts, on the features and the length of the construct as they are now', () => {
    expect(helper).toContain('siteRemovalTarget(frameFeaturesOf(sd?.features as Record<string, unknown> | undefined), opts?.annotation, sd?.sequence?.length ?? 0)')
    expect(helper).toContain('if (!target) return items')
  })

  it('selects the recognition site through the one write path, then asks the Workspace to start Silent mutations with the enzyme as the seed', () => {
    const run = helper.slice(helper.indexOf('const run = '))
    expect(run.indexOf('setMapSelection(range.start, range.end, editorName)')).toBeGreaterThan(-1)
    expect(run.indexOf('setMapSelection')).toBeLessThan(run.indexOf('RUN_TOOL_ON_RANGE_EVENT'))
    expect(run).toContain('detail: { editorName, toolId: SILENT_MUTATIONS_TOOL_ID, seed }')
    expect(read('../tools/silent/silentTool.tsx')).toContain(`id: '${SILENT_MUTATIONS_TOOL_ID}'`)
  })
})

describe('the Tools menu', () => {
  it('Enter on a search that finds only a hit that cannot run says why, in a message (it did nothing)', () => {
    const bar = read('TopBar.tsx')
    const branch = bar.slice(bar.indexOf('const top = enterTarget(hits, ctx'), bar.indexOf("if (top.action === 'queue')"))
    expect(branch).toMatch(/const why = first \? itemUnavailableReason\(first, ctx\) : null/)
    expect(branch).toMatch(/window\.toastr\?\.info\(`\$\{why\}\.`, first\.label\)/)
  })

  it('the condition under a greyed row is 12 px (it was 10 px: the one thing on the row worth reading)', () => {
    const css = read('../index.css')
    const rule = /\.app-bar-library__needs \{([^}]*)\}/.exec(css)![1]
    expect(rule).toMatch(/font-size: 12px/)
  })
})

describe('the Silent mutations window', () => {
  it('shows its instruction under the field it is about, before the Sequence View', () => {
    const silent = read('../tools/silent/SilentMutationsView.tsx')
    const at = silent.indexOf('Select an enzyme or enter a motif.')
    expect(at).toBeGreaterThan(-1)
    expect(silent.indexOf('Select an enzyme or enter a motif.', at + 1)).toBe(-1) // once
    expect(at).toBeGreaterThan(silent.indexOf('<AvoidSitesPicker'))
    expect(at).toBeLessThan(silent.indexOf('<SelectionSequenceView'))
  })
})
