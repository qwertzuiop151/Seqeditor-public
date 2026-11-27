// The catalogue is the ONE description of every module (moduleCatalog.ts). A registered tool without
// an entry would appear in the Tools menu without a sentence and on no start-screen list — the
// three-copies problem coming back one module at a time.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PINNED_IDS, MODULE_GROUPS, MODULE_INFO } from './moduleCatalog'

describe('module catalogue', () => {
  it('covers every registered tool', () => {
    // Read the registry's source: importing it drags the tool views (and ove.css) into node.
    // Its imports are relative to src/tools/: './digest/digestWorkbenchTool', '../search/librarySearchTool'.
    const src = readFileSync(new URL('../tools/registry.ts', import.meta.url), 'utf8')
    const files = [...src.matchAll(/from '(\.{1,2}\/[^']+)'/g)].map((m) => m[1]).filter((f) => !f.endsWith('toolTypes') && !f.endsWith('devModules'))
    expect(files.length).toBeGreaterThan(5)
    for (const f of files) {
      const tool = readFileSync(new URL(`../tools/${f}.tsx`, import.meta.url), 'utf8')
      const id = /\bid: '([^']+)'/.exec(tool)?.[1]
      expect(id, f).toBeDefined()
      expect(MODULE_INFO[`tool:${id}`], `catalogue entry for tool:${id}`).toBeDefined()
    }
  })

  it('every entry has a sentence, a known group, and no second person', () => {
    const groups = new Set(MODULE_GROUPS.map((g) => g.id))
    for (const [id, info] of Object.entries(MODULE_INFO)) {
      expect(groups.has(info.group), id).toBe(true)
      expect(info.what.length, id).toBeGreaterThan(20)
      expect(/\byour?\b/i.test(info.what), `${id}: second person`).toBe(false)
    }
  })

  it('carries no example lines, and says the simulated gel ONCE for every module that draws one (30.10.2026)', () => {
    // Inverted from the old example check: examples were removed as too much text.
    for (const [id, info] of Object.entries(MODULE_INFO)) expect('examples' in info, `${id}: example`).toBe(false)
    const page = readFileSync(new URL('./WorkspaceEmptyState.tsx', import.meta.url), 'utf8')
    expect(page.includes('app-start__eg')).toBe(false)
    const gel = MODULE_GROUPS.find((g) => g.note?.includes('simulated agarose gel'))
    expect(gel?.id).toBe('digest')
    for (const id of ['tool:digest', 'tool:pcr'])
      expect(MODULE_INFO[id].group, id).toBe('digest')
    for (const info of Object.values(MODULE_INFO)) expect(/gel\b/i.test(info.what) && /simulated/i.test(info.what)).toBe(false)
  })

  it('the default pins name real catalogue ids: the six modules used most, in the order given (19.11.2026)', () => {
    for (const id of DEFAULT_PINNED_IDS) expect(MODULE_INFO[id], id).toBeDefined()
    expect(DEFAULT_PINNED_IDS).toContain('annotate-primers')
    expect(DEFAULT_PINNED_IDS).toEqual(['enzymes', 'annotate-primers', 'tool:library-search', 'tool:digest', 'tool:pcr', 'tool:align-reads'])
    // the display options are behind the gear and no catalogue entries, so they cannot be pins
    for (const option of ['view', 'translation', 'fontsize']) expect(MODULE_INFO[option], option).toBeUndefined()
  })
})
