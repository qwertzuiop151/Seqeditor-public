// A window that scrolls an element into view goes through revealClearOfPinnedBars (tools/revealClearOfPinnedBars.ts), the ONE definition, because a call of `scrollIntoView` on its own puts the element
// under the bar that stays at the top of the area: 04.12.2026, the row of a junction in Custom cloning. Counted in src/ that day: two calls, both in that window, both through the helper now.
// A call that is written anew, in a window with a bar or in any other, fails here and is routed through the helper.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const SRC = path.resolve(__dirname)

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return sourceFiles(p)
    return e.isFile() && /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [p] : []
  })
}

describe('scrollIntoView', () => {
  it('is called nowhere in src/ but in the helper that keeps the element clear of the pinned bars', () => {
    const calls = sourceFiles(SRC)
      .filter((f) => path.basename(f) !== 'revealClearOfPinnedBars.ts')
      .filter((f) => /\bscrollIntoView\b/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(SRC, f).replace(/\\/g, '/'))
    expect(calls).toEqual([])
  })

  it('and the two places that reveal an element in Custom cloning (the row of a junction, the section of a PCR check) call the helper', () => {
    for (const file of ['tools/cloning/JunctionLines.tsx', 'tools/cloning/PcrCheckSection.tsx']) {
      expect(fs.readFileSync(path.join(SRC, file), 'utf8')).toMatch(/revealClearOfPinnedBars\(/)
    }
  })
})
