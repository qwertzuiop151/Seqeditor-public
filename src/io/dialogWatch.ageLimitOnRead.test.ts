// The three-day age limit of the file-dialog log applies when the log is READ.
//
// Whole-app review packet 3, io-folders-quickopen-diagnostics-03: the limit ran only when a new step was written, so a failure from
// weeks ago rode along on every feedback report until some file dialog was used again (the fault errorLog.ts fixed for itself,
// issues #141-#148). The module is loaded fresh over a stored log, as at an app start.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'seqeditor.dialogWatch.v1'
const DAY = 24 * 60 * 60 * 1000
const stored = new Map<string, string>()

beforeEach(() => {
  stored.clear()
  ;(globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, String(v)),
    removeItem: (k: string) => void stored.delete(k),
  }
  vi.resetModules()
})
afterEach(() => {
  delete (globalThis as Record<string, unknown>).localStorage
})

const step = (daysAgo: number, step: string, purpose = 'oligo-table') => ({ at: new Date(Date.now() - daysAgo * DAY).toISOString(), ms: 0, purpose, route: 'native', step })

describe('dialogSteps after a start with an old stored log', () => {
  it('returns nothing older than three days, so an old failure is not attached', async () => {
    stored.set(KEY, JSON.stringify([step(21, 'requested', 'open-construct'), step(21, 'focus-left', 'open-construct'), step(21, 'no-dialog')]))
    const w = await import('./dialogWatch')
    expect(w.dialogSteps()).toEqual([])
    expect(w.hasDialogFailure()).toBe(false)
  })

  it('control: a failure from yesterday is kept', async () => {
    stored.set(KEY, JSON.stringify([step(21, 'no-dialog', 'save-as'), step(1, 'requested'), step(1, 'no-dialog')]))
    const w = await import('./dialogWatch')
    expect(w.dialogSteps().map((s) => `${s.purpose}:${s.step}`)).toEqual(['oligo-table:requested', 'oligo-table:no-dialog'])
    expect(w.hasDialogFailure()).toBe(true)
  })
})
