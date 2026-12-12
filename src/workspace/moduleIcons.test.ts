// Guard for the unified module icon catalogue: every module has a declared icon (no fx fallback),
// every custom app-icon-* class has a CSS mask rule in index.css, open window tabs share the same
// module icons via docKindIconClass, and start screen tiles render item.icon.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MODULE_INFO } from './moduleCatalog'
import { MODULE_ICON_CLASS, docKindIconClass, moduleIconOf } from './moduleIcons'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('module icon catalogue', () => {
  it('declares an explicit icon for every module in MODULE_INFO, with zero fx icons', () => {
    for (const id of Object.keys(MODULE_INFO)) {
      expect(MODULE_ICON_CLASS[id], `missing icon for ${id}`).toBeTruthy()
      expect(MODULE_ICON_CLASS[id]).not.toBe('bp3-icon-derive-column')
      if (id.startsWith('tool:')) {
        const toolId = id.slice('tool:'.length)
        expect(docKindIconClass('some-tool-result', toolId)).toBe(moduleIconOf(id))
      }
    }
    expect(docKindIconClass('design')).toBe(moduleIconOf('design'))
    expect(docKindIconClass('sequence')).toBe('bp3-icon-document')
  })

  it('defines a CSS mask rule in index.css for every custom app-icon-* class', () => {
    const css = read('../index.css')
    const customClasses = new Set(Object.values(MODULE_ICON_CLASS).filter((c) => c.startsWith('app-icon-')))
    expect(customClasses.size).toBeGreaterThanOrEqual(14)
    for (const cls of customClasses) {
      expect(css, `missing CSS mask for .${cls}`).toContain(`.${cls}::before {`)
    }
  })

  it('removes bp3-icon-derive-column (fx) from barItems and Workspace and renders module icons on start screen tiles', () => {
    expect(read('./barItems.tsx')).not.toContain('bp3-icon-derive-column')
    expect(read('./Workspace.tsx')).not.toContain('bp3-icon-derive-column')
    expect(read('./Workspace.tsx')).toContain('docKindIconClass(d.kind, toolByResultKind(d.kind)?.id)')
    expect(read('./WorkspaceEmptyState.tsx')).toContain('app-start__icon ${item.icon}')
  })
})
