// Issue #79 — the module search.
//
// The ranking is tested on a fixture that MIRRORS the real vocabulary rather than on the live
// registry: importing `buildBarItems` drags in ViewMenu/TranslationControls and, through the tool
// registry, `@teselagen/ove/ove.css`, which the node test environment cannot parse (it fails the
// whole file with "Unknown file extension .css" — the same trap that forced the maps to be imported
// with React.lazy). The one thing a fixture CANNOT check — that every real module actually declares
// keywords — is checked separately below, on the source files.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { filterBarItems } from './barItemSearch'
import type { BarItem } from './barItems'

const item = (id: string, label: string, title: string, keywords: string[]): BarItem => ({
  id,
  label,
  title,
  icon: '',
  needs: { target: 'a construct', gate: 'none' as const },
  keywords,
  render: () => null,
})

const items: BarItem[] = [
  item('tool:digest', 'Digest', 'Digest', ['gel', 'bands', 'fragment sizes', 'restriction']),
  item('tool:pcr', 'PCR specificity check', 'PCR specificity check', ['mispriming', 'off-target', 'amplicon', 'Tm']),
  item('tool:gc', 'GC content', 'GC content', ['AT rich', 'composition', 'profile']),
  item('tool:random', 'Random sequence', 'Random sequence', ['spacer', 'filler', 'GC content', 'synthetic']),
  item('enzymes', 'Enzymes', "Choose which restriction enzymes' cut sites are shown", ['cut sites', 'restriction']),
]
const labels = (q: string) => filterBarItems(items, q).map((h) => h.item.label)

describe('filterBarItems', () => {
  it('an empty query is the unfiltered menu, in its original order', () => {
    expect(filterBarItems(items, '').map((h) => h.item.id)).toEqual(items.map((i) => i.id))
    expect(filterBarItems(items, '   ').map((h) => h.item.id)).toEqual(items.map((i) => i.id))
  })

  it('finds a module by name, case-insensitively', () => {
    expect(labels('digest')).toContain('Digest')
    expect(labels('DIGEST')).toContain('Digest')
    expect(labels('rand')).toContain('Random sequence')
  })

  it('finds a module by WHAT IT DOES, which is the point', () => {
    // None of these words appear in the module's label.
    expect(labels('gel')).toContain('Digest')
    expect(labels('mispriming')).toContain('PCR specificity check')
    expect(labels('spacer')).toContain('Random sequence')
    expect(labels('cut sites')).toContain('Enzymes')
  })

  it('finds a module by its DESCRIPTION when neither name nor keyword carries the word', () => {
    expect(labels('shown')).toEqual(['Enzymes'])
  })

  it('says WHICH keyword matched, so the row explains itself', () => {
    const hit = filterBarItems(items, 'mispriming').find((h) => h.item.label === 'PCR specificity check')!
    expect(hit.via).toBe('mispriming')
    // A name match needs no explanation, and must not get a redundant one.
    expect(filterBarItems(items, 'digest').find((h) => h.item.label === 'Digest')!.via).toBeNull()
  })

  it('ranks a name match above a keyword match', () => {
    // "GC content" is one module's NAME and another's keyword.
    const ranked = labels('gc content')
    expect(ranked.indexOf('GC content')).toBeLessThan(ranked.indexOf('Random sequence'))
  })

  it('requires EVERY term to match (AND, not OR)', () => {
    expect(labels('restriction gel')).toEqual(['Digest'])
    expect(labels('digest nonsensewordhere')).toEqual([])
  })

  it('returns nothing for a query that matches nothing, rather than everything', () => {
    expect(labels('zzzzzz')).toEqual([])
  })
})

// A module nobody can find is invisible once there are twenty of them — which is the whole reason for
// issue #79. Checked on the SOURCE because the registry cannot be imported here (see the file header).
describe('every registered module declares search keywords', () => {
  const SRC = path.resolve(__dirname, '..')

  it('every ToolDef has a non-empty keywords array', () => {
    const registry = fs.readFileSync(path.join(SRC, 'tools/registry.ts'), 'utf8')
    // The tool modules imported by the registry — the exact set the menu will show.
    const toolFiles = [...registry.matchAll(/from '([^']+)'/g)]
      .map((m) => m[1])
      .filter((p) => p.endsWith('Tool'))
      .map((p) => path.join(SRC, 'tools', `${p}.tsx`).replace(`tools${path.sep}..${path.sep}`, ''))

    expect(toolFiles.length).toBeGreaterThanOrEqual(7)
    for (const file of toolFiles) {
      const src = fs.readFileSync(file, 'utf8')
      expect(src, `${path.basename(file)} must declare keywords for the module search`).toMatch(
        /keywords:\s*\[\s*'/,
      )
    }
  })

  // Six launcher calls since 2026-11-19: BLAST, Enzymes, Enzymes cutting here, Annotate primers, Designer and the one for the
  // registry tools. (Undo, Redo, Help and the three view controls were five more; they are no bar items any more.)
  it('every launcher in the bar registry passes keywords', () => {
    const src = fs.readFileSync(path.join(SRC, 'workspace/barItems.tsx'), 'utf8')
    // Each call inside buildBarItems ends with a keyword array literal before its closing paren.
    const calls = src.slice(src.indexOf('export function buildBarItems'))
    const launchers = [...calls.matchAll(/\b(launcher|control)\(/g)]
    expect(launchers.length).toBeGreaterThanOrEqual(6)
    // One array literal of keywords per hand-written item (the registry-driven tools pass t.keywords).
    const arrays = [...calls.matchAll(/\[\s*'[^']+'/g)]
    expect(arrays.length).toBeGreaterThanOrEqual(launchers.length - 1)
    expect(calls).toContain('t.keywords')
  })
})
