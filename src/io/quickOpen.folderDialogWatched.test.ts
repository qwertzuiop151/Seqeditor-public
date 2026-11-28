// The folder dialog behind "+ Folder" and "Add folder…" is watched like every file dialog.
//
// Issue #218 (26.11.2026): on institute PCs this dialog appeared late, and it was the one dialog of
// the app that left no record at all, so the report carried no number. These tests pin that an
// attempt through `pickPlasmidFolder` lands in the dialog log, in all four outcomes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_DIALOG_AFTER, clearDialogSteps, dialogSteps, setDialogFailureListener } from './dialogWatch'
import { pickPlasmidFolder } from './quickOpen'

let answer: () => Promise<string | null>
const failures: string[] = []

beforeEach(() => {
  const g = globalThis as Record<string, unknown>
  const w = new EventTarget() as EventTarget & Record<string, unknown>
  w.seqEditorNative = { pickFolder: () => answer(), listFolder: async () => ({ files: [] }), readFile: async () => ({}) }
  g.window = w
  g.document = { hasFocus: () => true }
  clearDialogSteps()
  failures.length = 0
  setDialogFailureListener((info) => failures.push(`${info.purpose}:${info.reason}`))
})
afterEach(() => {
  setDialogFailureListener(null)
  vi.useRealTimers()
  const g = globalThis as Record<string, unknown>
  delete g.window
  delete g.document
})

const steps = () => dialogSteps().map((s) => `${s.purpose}:${s.step}${s.detail ? ` (${s.detail})` : ''}`)
const blur = () => (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(new Event('blur'))

describe('pickPlasmidFolder records its dialog', () => {
  it('a chosen folder is recorded as picked', async () => {
    answer = async () => {
      blur()
      return 'Z:\\lab\\Plasmide'
    }
    const folder = await pickPlasmidFolder()
    expect(folder?.name).toBe('Plasmide')
    expect(steps()).toEqual(['folder:requested', 'folder:focus-left', 'folder:picked (1 folder)'])
    expect(failures).toEqual([])
  })

  it('an instant empty answer without focus leaving is the missing dialog', async () => {
    answer = async () => null
    expect(await pickPlasmidFolder()).toBeNull()
    expect(steps().map((s) => s.split(' ')[0])).toEqual(['folder:requested', 'folder:no-dialog'])
    expect(failures).toHaveLength(1)
  })

  it('a late dialog is recorded with its wait', async () => {
    vi.useFakeTimers()
    let settle: (p: string | null) => void = () => {}
    answer = () => new Promise((r) => (settle = r))
    const pending = pickPlasmidFolder()
    vi.advanceTimersByTime(NO_DIALOG_AFTER + 2_500)
    blur()
    settle(null)
    expect(await pending).toBeNull()
    expect(steps()).toEqual([
      'folder:requested',
      `folder:slow (no dialog within ${NO_DIALOG_AFTER} ms; still waiting)`,
      `folder:focus-left (the dialog appeared after ${NO_DIALOG_AFTER + 2_500} ms)`,
      'folder:cancelled',
    ])
    expect(failures).toEqual([])
  })

  it('a rejected call is recorded as failed and still thrown', async () => {
    answer = async () => {
      throw new Error("Error invoking remote method 'quickopen:pickFolder': Error: boom")
    }
    await expect(pickPlasmidFolder()).rejects.toThrow('boom')
    expect(steps().at(-1)).toBe('folder:failed (boom)')
    expect(failures).toEqual(['folder:boom'])
  })
})
