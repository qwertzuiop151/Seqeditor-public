// A raw NUL byte in a source file makes git treat that file as BINARY: `git diff` then prints
// "Binary files a/… and b/… differ" instead of the change, ripgrep prints "Binary file … matches"
// instead of the line, and code-indexing tools skip the file entirely. FIVE modules had picked one
// up as a key separator inside a template literal (`${name}<NUL>${start}`), so their diffs were
// unreviewable — found in the 2026-07-25 whole-app review. (The review itself only spotted four;
// the fifth, librarySearch.ts, turned up the moment this test first ran — which is the argument
// for having it: a byte nobody can see is not something to re-audit by hand.)
//
// The separator itself is a good idea; only the ENCODING was wrong. Written as the escape
// `\u0000` the runtime value is identical and the file stays text. This test keeps it that way.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SRC = resolve(__dirname)

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.(ts|tsx|css)$/.test(entry)) out.push(p)
  }
  return out
}

describe('source files stay TEXT (git must be able to diff them)', () => {
  const files = sourceFiles(SRC)

  it('finds the source tree', () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it('no source file contains a raw NUL or other C0 control byte', () => {
    // Tab (09), LF (0A) and CR (0D) are the legitimate ones; everything else in C0 turns the file
    // binary or is invisible in an editor. Report every offender at once rather than the first.
    const offenders: string[] = []
    for (const f of files) {
      const buf = readFileSync(f)
      for (let i = 0; i < buf.length; i++) {
        const b = buf[i]
        if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
          const line = buf.subarray(0, i).toString('utf8').split('\n').length
          offenders.push(
            `${f.slice(SRC.length + 1)}:${line} contains 0x${b.toString(16).padStart(2, '0')} ` +
              `— write it as an escape (e.g. \\u0000) instead of the raw byte`,
          )
          break
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
