// The headless harness is read by Node, never by the app: nothing outside src/headless/ imports from it (so it cannot reach the Vite bundle), and its own files import nothing
// that needs a window or Electron (no React component, no Blueprint, no OVE, no Electron).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '..')
const HEADLESS = resolve(__dirname)

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p)
  }
  return out
}

const importsOf = (text: string): string[] => [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1])

describe('the headless harness stays out of the app', () => {
  it('no file outside src/headless imports from src/headless', () => {
    const offenders = sourceFiles(SRC)
      .filter((f) => !f.startsWith(HEADLESS + sep))
      .filter((f) => importsOf(readFileSync(f, 'utf8')).some((spec) => /(^|\/)headless\//.test(spec) || /headlessApi|headlessCli/.test(spec)))
      .map((f) => relative(SRC, f))
    expect(offenders).toEqual([])
  })

  it('the files of the harness import no window code and no Electron', () => {
    const files = sourceFiles(HEADLESS).filter((f) => !f.endsWith('.test.ts'))
    expect(files.length).toBeGreaterThan(8)
    const offenders: string[] = []
    for (const f of files) {
      for (const spec of importsOf(readFileSync(f, 'utf8'))) {
        if (/^(electron|react|react-dom\/client|@blueprintjs|@teselagen\/ove|@teselagen\/ui|vite)/.test(spec) || /\.(tsx|css)$/.test(spec)) {
          // react and react-dom/server are loaded by the gel operation on purpose, to render a component of the app to a string
          if (relative(HEADLESS, f) === 'headlessGelOperation.ts' && /^react(-dom\/server)?$/.test(spec)) continue
          offenders.push(`${relative(SRC, f)} imports ${spec}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
