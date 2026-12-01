// One version (2026-10-29: no two versions to handle all the time):
// Custom cloning is in every build, next to Golden Gate assembly. Both were marked "Work in progress" from 2026-10-29; on 2026-11-06
// Custom cloning was declared finished and on 2026-12-01 Golden Gate assembly was, so only Linear map carries the mark now and the
// first test pins THAT (turned round, a project rule, not deleted). The windows of Custom cloning and Golden Gate keep the catalogue-driven conditional, so marking
// either again is one line in moduleCatalog.ts. The last test turns the old dev-switch rule round, so the next agent does not put the gate back
// as someone's cleanup. The source guards read the files because the views drag the OVE store (and ove.css) into node.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { MODULE_INFO } from './moduleCatalog'
import WipBadge from '../ui/WipBadge'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('work in progress', () => {
  it('marks exactly Linear map (Custom cloning finished since 06.11.2026, Golden Gate assembly since 01.12.2026; Linear map new on 19.11.2026)', () => {
    const marked = Object.entries(MODULE_INFO)
      .filter(([, info]) => info.wip)
      .map(([id]) => id)
      .sort()
    // 'tool:digest' carried the mark for one version (2.16.78, beside the three modules it replaced); it was accepted on 2026-11-19.
    expect(marked).toEqual(['tool:linear-map'])
    expect(MODULE_INFO['tool:digest'].wip).toBeFalsy()
    expect(MODULE_INFO['tool:custom-cloning'].wip).toBeFalsy()
    expect(MODULE_INFO['tool:golden-gate'].wip).toBeFalsy()
  })

  it('shows the mark where a module is listed (Tools menu, start screen) and in its own window', () => {
    expect(read('./TopBar.tsx')).toMatch(/<WipBadge module=\{item\.id\} \/>/)
    expect(read('./WorkspaceEmptyState.tsx')).toMatch(/<WipBadge module=\{item\.id\} \/>/)
    expect(read('../tools/cloning/CloningView.tsx')).toMatch(/<WipBadge module="tool:custom-cloning" \/>/)
    expect(read('../tools/goldengate/GoldenGateView.tsx')).toMatch(/<WipBadge module="tool:golden-gate" \/>/)
    expect(read('../tools/linearmap/LinearMapView.tsx')).toMatch(/<WipBadge module="tool:linear-map" \/>/)
  })

  it('leaves the decision to the badge: it shows its text for a module the catalogue marks and for no other', () => {
    for (const [id, info] of Object.entries(MODULE_INFO)) {
      expect(renderToStaticMarkup(createElement(WipBadge, { module: id })), id).toBe(info.wip ? '<span class="wip-badge">Work in progress</span>' : '')
    }
    expect(renderToStaticMarkup(createElement(WipBadge, { module: 'no-such-module' }))).toBe('')
  })

  it('is asked for a module the catalogue has: every id a window or a list gives it is an entry of MODULE_INFO', () => {
    const SRC = join(__dirname, '..')
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : d.name.endsWith('.tsx') && !d.name.endsWith('.test.tsx') ? [join(dir, d.name)] : []))
    const asked: string[] = []
    for (const f of walk(SRC)) for (const m of readFileSync(f, 'utf8').matchAll(/<WipBadge module="([^"]+)"/g)) asked.push(`${relative(SRC, f).replace(/\\/g, '/')}: ${m[1]}`)
    expect(asked.length).toBeGreaterThanOrEqual(2)
    for (const a of asked) expect(Object.keys(MODULE_INFO), a).toContain(a.split(': ')[1])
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
