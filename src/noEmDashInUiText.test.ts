// A project rule (2026-10-10: such obvious signs of generated text do not belong in the app,
// wherever they are): no em dash in any text the app can show. Since 2026-10-11 no en dash either, in any
// role (ranges, empty table cells), because in the code it shows at once that the text was generated;
// the keyboard hyphen is used instead.
// Scans every string literal, template piece and JSX text under src/ through the TypeScript AST,
// so code comments (which nobody sees) are left alone. A character the code has to HANDLE, such as
// the transliteration table in sbdCreate.ts, is written as an escape (`'—'`), which this test
// reads in its raw form and therefore lets through.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname)
const EM_DASH = '—'
const EN_DASH = '–'

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return sourceFiles(p)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : []
  })
}

function textNodes(file: string): { line: number; raw: string }[] {
  const src = readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: { line: number; raw: string }[] = []
  const visit = (n: ts.Node) => {
    if (
      ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) ||
      ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n) ||
      // a regex that parses a window title would silently stop matching once the title changed
      ts.isRegularExpressionLiteral(n)
    ) {
      out.push({ line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, raw: n.getText() })
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

describe('no em dash in UI text', () => {
  const offenders = sourceFiles(ROOT).flatMap((f) =>
    textNodes(f)
      .filter((t) => t.raw.includes(EM_DASH) || t.raw.includes(EN_DASH))
      .map((t) => `${relative(ROOT, f)}:${t.line}: ${t.raw.replace(/\s+/g, ' ').slice(0, 120)}`),
  )

  it('no string literal, template or JSX text under src/ contains an em dash or an en dash', () => {
    expect(offenders).toEqual([])
  })

  it('the scan really sees text nodes (it would pass vacuously on an empty walk)', () => {
    expect(sourceFiles(ROOT).length).toBeGreaterThan(100)
    const probe = textNodes(join(ROOT, 'tools', 'digest', 'digestWorkbenchTool.tsx'))
    expect(probe.length).toBeGreaterThan(0)
  })
})
