// UI prototype f (29.11.2026): the start screen's numbered steps are dynamic. Only the steps still to do are listed, in their order, and a
// done step leaves the list (no check mark, no "done" row); with nothing left there is no list (the set-up screen).
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { startSteps } from './startScreenSteps'

const screen = fs.readFileSync(path.join(__dirname, 'WorkspaceEmptyState.tsx'), 'utf8').replace(/\r\n/g, '\n')

describe('startSteps', () => {
  it('a new user: folder, open by name, oligo list', () => {
    expect(startSteps({ hasFolder: false, openedByName: false, hasList: false })).toEqual(['folder', 'open', 'oligo'])
  })
  it('after the folder: the name field and the oligo list remain', () => {
    expect(startSteps({ hasFolder: true, openedByName: false, hasList: false })).toEqual(['open', 'oligo'])
  })
  it('after a construct was opened by name: only the optional oligo list remains', () => {
    expect(startSteps({ hasFolder: true, openedByName: true, hasList: false })).toEqual(['oligo'])
  })
  it('a list added before the folder: folder and open remain', () => {
    expect(startSteps({ hasFolder: false, openedByName: false, hasList: true })).toEqual(['folder', 'open'])
  })
  it('nothing left: no steps', () => {
    expect(startSteps({ hasFolder: true, openedByName: true, hasList: true })).toEqual([])
  })
})

describe('the start screen renders the steps', () => {
  it('as an ordered list only while steps remain, with no done marks', () => {
    expect(screen).toContain('{steps.length > 0 && stepsAreNumbered(steps) && (\n            <ol className="app-start__steps app-start__steps--dynamic">')
    // the optional oligo-table step alone stands without a number (decision 29.11.2026)
    expect(screen).toContain('{steps.length > 0 && !stepsAreNumbered(steps) && <div className="app-start__steps--single">{oligoStep}</div>}')
    expect(screen).not.toMatch(/bp3-icon-tick|is-done|✓/)
  })
  it('the name field stands in the list while opening by name is a step, and first on the set-up screen otherwise (one field, never two)', () => {
    expect(screen).toContain("{quick.supported && quick.hasFolder && !steps.includes('open') && <QuickOpen variant=\"hero\" inputRef={heroInput} />}")
    expect(screen).toContain('{quick.hasFolder ? <QuickOpen variant="hero" inputRef={heroInput} /> : <span className="app-start__steplater">Open a construct by name</span>}')
  })
  it('"opened by name" is the recently-opened list', () => {
    expect(screen).toContain('openedByName: recents.recent.some((k) => !isDocumentKey(k))')
  })
})

describe('the optional oligo-table step alone has no number', () => {
  it('numbers only while a required step is open', async () => {
    const { stepsAreNumbered } = await import('./startScreenSteps')
    expect(stepsAreNumbered(['folder', 'open', 'oligo'])).toBe(true)
    expect(stepsAreNumbered(['open', 'oligo'])).toBe(true)
    expect(stepsAreNumbered(['oligo'])).toBe(false)
  })
})
