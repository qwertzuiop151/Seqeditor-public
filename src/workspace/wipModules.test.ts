// One version (2026-10-29: no two versions to handle all the time):
// Custom cloning is in every build, next to Golden Gate assembly. Both were marked "Work in progress" from 2026-10-29; on 2026-11-06
// Custom cloning was declared finished, so only Golden Gate carries the mark now and the
// first test pins THAT (turned round, a project rule, not deleted). Custom cloning's window keeps the catalogue-driven conditional, so marking
// it again is one line in moduleCatalog.ts. The last test turns the old dev-switch rule round, so the next agent does not put the gate back
// as someone's cleanup. The source guards read the files because the views drag the OVE store (and ove.css) into node.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { MODULE_INFO } from './moduleCatalog'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('work in progress', () => {
  it('marks exactly Golden Gate assembly and Linear map (Custom cloning finished since 06.11.2026; Linear map new on 19.11.2026)', () => {
    const marked = Object.entries(MODULE_INFO)
      .filter(([, info]) => info.wip)
      .map(([id]) => id)
      .sort()
    // 'tool:digest' carried the mark for one version (2.16.78, beside the three modules it replaced); it was accepted on 2026-11-19.
    expect(marked).toEqual(['tool:golden-gate', 'tool:linear-map'])
    expect(MODULE_INFO['tool:digest'].wip).toBeFalsy()
    expect(MODULE_INFO['tool:custom-cloning'].wip).toBeFalsy()
  })

  it('shows the mark where a module is listed (Tools menu, start screen) and in its own window', () => {
    expect(read('./TopBar.tsx')).toMatch(/item\.info\?\.wip && <WipBadge/)
    expect(read('./WorkspaceEmptyState.tsx')).toMatch(/item\.info\?\.wip && <WipBadge/)
    expect(read('../tools/cloning/CloningView.tsx')).toMatch(/moduleInfoOf\('tool:custom-cloning'\)\?\.wip && <WipBadge/)
    expect(read('../tools/goldengate/GoldenGateView.tsx')).toMatch(/moduleInfoOf\('tool:golden-gate'\)\?\.wip && <WipBadge/)
    expect(read('../tools/linearmap/LinearMapView.tsx')).toMatch(/moduleInfoOf\('tool:linear-map'\)\?\.wip && <WipBadge/)
  })

  it('lists both on the start page (Custom cloning since 30.10.2026)', () => {
    expect(MODULE_INFO['tool:custom-cloning'].tile).toBe(true)
    expect(MODULE_INFO['tool:golden-gate'].tile).toBe(true)
  })

  it('has one text for it', () => {
    expect(read('../ui/WipBadge.tsx')).toMatch(/WIP_TEXT = 'Work in progress'/)
  })
})

describe('one version: Custom cloning is not behind the dev switch any more', () => {
  it('is registered unconditionally and its menu entry is offered in every build', () => {
    const registry = read('../tools/registry.ts')
    expect(registry).not.toMatch(/DEV_MODULES/)
    expect(registry).toMatch(/^\s+customCloningTool,$/m)
    expect(read('./DocPane.tsx')).not.toMatch(/DEV_MODULES/)
  })
})
