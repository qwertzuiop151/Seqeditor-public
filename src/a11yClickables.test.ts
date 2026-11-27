// Anything clickable must be reachable without a mouse, and must say what it is.
//
// Two rules, both of which the app satisfied at some point and could silently lose again — which is
// the only reason to spend a test on them. A guard that is written after the fix is what keeps the
// fix; the audit item that produced this ("~15 icon-only buttons rely on `title` alone") had already
// been fixed once and nobody would have noticed it coming back.
//
// Note what this test CANNOT see (the lesson from `noGermanUiStrings`, which scanned string literals
// and therefore missed every piece of JSX text): it reads source text with regular expressions, so a
// control assembled at runtime, or one rendered by Blueprint from props, is invisible here. It
// catches the shape we actually write by hand.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const SRC = path.resolve(__dirname)

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return tsxFiles(p)
    return e.isFile() && e.name.endsWith('.tsx') ? [p] : []
  })
}

const rel = (p: string) => path.relative(SRC, p).replace(/\\/g, '/')

/**
 * The attributes of every `<tag …>` opening tag, read with brace awareness.
 *
 * A plain `<div[^>]*>` is WRONG here, and produced a false positive the first time this test ran: an
 * arrow function in a prop (`onKeyDown={(e) => …}`) contains a `>`, so the naive match ends inside
 * the attribute list and never sees the props that follow. The tag ends at the first `>` that is not
 * inside braces or quotes.
 */
function openingTags(src: string, names: string[]): { name: string; attrs: string; index: number }[] {
  const out: { name: string; attrs: string; index: number }[] = []
  const start = new RegExp(`<(${names.join('|')})(?=[\\s/>])`, 'g')
  for (const m of src.matchAll(start)) {
    const from = (m.index ?? 0) + m[0].length
    let i = from
    let depth = 0
    let quote = ''
    for (; i < src.length; i++) {
      const c = src[i]
      if (quote) {
        if (c === quote) quote = ''
        continue
      }
      if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) break
    }
    out.push({ name: m[1], attrs: src.slice(from, i), index: m.index ?? 0 })
  }
  return out
}

describe('clickable things stay usable without a mouse', () => {
  it('every icon-only button carries an accessible name', () => {
    const offenders: string[] = []
    for (const file of tsxFiles(SRC)) {
      const src = fs.readFileSync(file, 'utf8')
      for (const m of src.matchAll(/<button\b([^>]*?)>([\s\S]*?)<\/button>/g)) {
        const [, attrs, inner] = m
        if (attrs.includes('aria-label')) continue
        if (!attrs.includes('bp3-icon-')) continue
        // Strip JSX expressions and nested tags: what is left is the visible label, if any.
        const visible = inner.replace(/\{[^{}]*\}/g, '').replace(/<[^>]*>/g, '')
        if (/[A-Za-z0-9]/.test(visible)) continue
        offenders.push(`${rel(file)}:${src.slice(0, m.index).split('\n').length} — icon-only button with no aria-label`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('no div or span is clickable without also answering the keyboard', () => {
    const offenders: string[] = []
    for (const file of tsxFiles(SRC)) {
      const src = fs.readFileSync(file, 'utf8')
      for (const tag of openingTags(src, ['div', 'span', 'li', 'td'])) {
        if (!tag.attrs.includes('onClick')) continue
        // A mouse-only affordance is fine when a real control does the same job elsewhere; what is
        // not fine is being the ONLY way to reach an action. `role` + `onKeyDown` is the marker that
        // somebody thought about it.
        if (tag.attrs.includes('role=') && tag.attrs.includes('onKeyDown')) continue
        offenders.push(`${rel(file)}:${src.slice(0, tag.index).split('\n').length} — <${tag.name} onClick> without role + onKeyDown`)
      }
    }
    expect(offenders).toEqual([])
  })

  // Rows and header cells of a table have a role of their own (row, columnheader), so no role= is asked of them; what a clickable one needs is a place in the tab order and the key handler.
  // Review layer D, finding ggt-04: the scan above read div, span, li and td only, so the list rows of the Golden Gate window (<tr role="button" tabIndex onClick onKeyDown>) could lose the
  // three together and nothing said so. The two clickable table parts below, of other modules, have no keyboard path yet (measured 27.11.2026): they are named here so that the guard is green
  // with the debt in sight; a new one written without keys fails the test, and an entry goes from the list when its element gets them.
  const MOUSE_ONLY_TABLE_PARTS = ['tools/linearmap/LinearMapView.tsx <th>', 'tools/pcr/RegionPrimersView.tsx <tr>']

  it('no table row or header cell is clickable without a tab stop and a key handler (the known gaps of other modules aside)', () => {
    const missing: string[] = []
    let clickable = 0
    for (const file of tsxFiles(SRC)) {
      const src = fs.readFileSync(file, 'utf8')
      for (const tag of openingTags(src, ['tr', 'th'])) {
        if (!tag.attrs.includes('onClick')) continue
        clickable++
        if (tag.attrs.includes('tabIndex') && tag.attrs.includes('onKeyDown')) continue
        missing.push(`${rel(file)} <${tag.name}>`)
      }
    }
    expect(clickable, 'the scan found clickable table rows at all (the rows of the Golden Gate window among them)').toBeGreaterThan(3)
    expect(missing.filter((m) => !MOUSE_ONLY_TABLE_PARTS.includes(m))).toEqual([])
  })

  it('the list rows of the Golden Gate window are clickable table rows the scan reads, with role, tab stop and key handler together', () => {
    const view = fs.readFileSync(path.join(SRC, 'tools/goldengate/GoldenGateView.tsx'), 'utf8')
    const rows = openingTags(view, ['tr']).filter((t) => t.attrs.includes('onClick'))
    expect(rows).toHaveLength(1)
    for (const marker of ['role="button"', 'tabIndex={0}', 'onKeyDown={keyActivate(onAdd)}']) expect(rows[0].attrs, marker).toContain(marker)
  })
})
