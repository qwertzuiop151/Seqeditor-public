// keyActivate: Enter and Space on a clickable that is no <button>. The handler was written out eight times (the Golden Gate list row had the one definition, seven more stood inline in the FASTQ
// reads list, the library search and the two digest result tables; whole-app review, level G, A8). A source guard keeps it to one.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { KeyboardEvent } from 'react'
import { describe, expect, it } from 'vitest'
import { keyActivate } from './keyActivate'

/** A key event that records what the handler does to it, in one list with whatever else the test records (the action), in order. */
function press(key: string, did: string[] = []) {
  const e = { key, preventDefault: () => did.push('preventDefault'), stopPropagation: () => did.push('stopPropagation') } as unknown as KeyboardEvent
  return { e, did }
}

describe('Enter and Space on a clickable that is no button', () => {
  for (const [name, key] of [['Enter', 'Enter'], ['Space', ' ']]) {
    it(`${name} takes the key from the browser (Space would scroll the list) and then runs the action once`, () => {
      const { e, did } = press(key)
      keyActivate(() => did.push('action'))(e)
      expect(did).toEqual(['preventDefault', 'action'])
    })
  }

  it('leaves every other key alone: the action does not run and the browser keeps the key', () => {
    for (const key of ['Escape', 'Tab', 'ArrowDown', 'a', 'Spacebar', 'enter', '']) {
      const { e, did } = press(key)
      keyActivate(() => did.push('action'))(e)
      expect({ key, did }).toEqual({ key, did: [] })
    }
  })

  it('stops the key from reaching the element around it only where that is asked (a pill or a chevron inside a result row)', () => {
    const plain = press('Enter')
    keyActivate(() => plain.did.push('action'))(plain.e)
    expect(plain.did).toEqual(['preventDefault', 'action'])

    const inner = press(' ')
    keyActivate(() => inner.did.push('action'), { stopPropagation: true })(inner.e)
    expect(inner.did).toEqual(['preventDefault', 'stopPropagation', 'action'])

    const notAsked = press(' ')
    keyActivate(() => notAsked.did.push('action'), { stopPropagation: false })(notAsked.e)
    expect(notAsked.did).toEqual(['preventDefault', 'action'])
  })

  it('does not stop the key of a key it ignores, even where stopping is asked', () => {
    const { e, did } = press('Tab')
    keyActivate(() => did.push('action'), { stopPropagation: true })(e)
    expect(did).toEqual([])
  })
})

const SRC = join(__dirname, '..')
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name)
    if (d.isDirectory()) return sourceFiles(p)
    return d.isFile() && /\.tsx?$/.test(d.name) && !/\.test\.tsx?$/.test(d.name) ? [p] : []
  })

describe('the clickables inside a result row of the library search', () => {
  // the row opens the construct on Enter; the pill that counts the matches of a group and the chevron that opens it sit inside it, so their key must not reach the row
  const view = readFileSync(join(SRC, 'search/LibrarySearchView.tsx'), 'utf8')

  it('stop the key from reaching the row: both toggle the group with stopPropagation', () => {
    expect(view.match(/keyActivate\(\(\) => toggleGroup\(g\.key\), \{ stopPropagation: true \}\)/g)?.length).toBe(2)
    expect(view).not.toMatch(/keyActivate\(\(\) => toggleGroup\(g\.key\)\)/)
  })
})

describe('the handler', () => {
  it('is defined once: no file of the app but keyActivate.ts tests for Enter or Space itself', () => {
    const spelledOut = /key === 'Enter' \|\| \w+\.key === ' '|key === ' ' \|\| \w+\.key === 'Enter'/
    const where = sourceFiles(SRC)
      .filter((f) => spelledOut.test(readFileSync(f, 'utf8')))
      .map((f) => relative(SRC, f).replace(/\\/g, '/'))
    expect(where).toEqual(['util/keyActivate.ts'])
  })
})
