// The watchdog's one hard job (issue #101): tell "the user cancelled" apart from "there was never
// a dialog". Get that wrong in either direction and it is worse than nothing — a false alarm on
// every cancel trains the user to ignore it, and a missed failure leaves the next report saying
// "the button does nothing" again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NO_DIALOG_AFTER,
  NO_DIALOG_GIVE_UP,
  RESOLVE_FLOOR,
  clearDialogSteps,
  dialogSteps,
  formatDialogSteps,
  hasDialogFailure,
  setDialogFailureListener,
  summariseDialogSteps,
  watchDialog,
} from './dialogWatch'

// The suite runs in the node environment (no jsdom in this project), so the two browser APIs the
// watchdog actually uses are provided here: a window that can emit `blur`, and a document that can
// be asked whether it still holds focus. Node's own EventTarget is the real thing, so the listener
// registration and removal under test are not faked — only the host object is.
function installWindow(hasFocus = true): void {
  const g = globalThis as unknown as { window?: unknown; document?: unknown }
  g.window = new EventTarget()
  g.document = { hasFocus: () => hasFocus }
}
function removeWindow(): void {
  const g = globalThis as unknown as { window?: unknown; document?: unknown }
  delete g.window
  delete g.document
}
const blur = () => (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(new Event('blur'))

describe('watchDialog', () => {
  let failures: string[]

  beforeEach(() => {
    vi.useFakeTimers()
    installWindow()
    clearDialogSteps()
    failures = []
    setDialogFailureListener((info) => failures.push(`${info.purpose}:${info.reason}`))
  })
  afterEach(() => {
    setDialogFailureListener(null)
    removeWindow()
    vi.useRealTimers()
  })

  const stepsOf = () => dialogSteps().map((s) => s.step)

  it('a real cancel is NOT a failure — focus left the window, so a dialog was there', () => {
    const w = watchDialog('oligo-table', 'native')
    blur() // the OS dialog took focus
    vi.advanceTimersByTime(4000) // the user reads it for a while…
    w.cancelled() // …and presses Cancel
    expect(failures).toEqual([])
    expect(stepsOf()).toEqual(['requested', 'focus-left', 'cancelled'])
  })

  it('a slow cancel without focus evidence is still allowed', () => {
    // Some environments may not deliver a blur. Time alone then stands in for a human: nobody
    // dismisses a dialog in under RESOLVE_FLOOR ms, so beyond it we give the benefit of the doubt
    // rather than cry wolf.
    const w = watchDialog('oligo-table', 'native')
    vi.advanceTimersByTime(RESOLVE_FLOOR + 50)
    w.cancelled()
    expect(failures).toEqual([])
    expect(stepsOf()).toContain('cancelled')
  })

  it('returning nothing instantly, with focus never leaving, IS the failure', () => {
    const w = watchDialog('oligo-table', 'native')
    vi.advanceTimersByTime(5) // no dialog could have opened and closed in 5 ms
    w.cancelled()
    expect(failures).toHaveLength(1)
    expect(stepsOf()).toEqual(['requested', 'no-dialog'])
  })

  it('never settling and never taking focus IS the failure, after the give-up deadline', () => {
    watchDialog('open-construct', 'input')
    vi.advanceTimersByTime(NO_DIALOG_AFTER + 10)
    // revised 28.11.2026 (issues #218, #221): past the first mark the attempt is only SLOW
    expect(failures).toEqual([])
    expect(stepsOf()).toEqual(['requested', 'slow'])
    vi.advanceTimersByTime(NO_DIALOG_GIVE_UP - NO_DIALOG_AFTER)
    expect(failures).toEqual([`open-construct:the dialog did not appear within ${NO_DIALOG_GIVE_UP / 1000} s`])
    expect(stepsOf()).toEqual(['requested', 'slow', 'no-dialog'])
  })

  it('a dialog that appears late is recorded with its wait, and is not reported as missing', () => {
    // The shape of issue #221: requested, nothing for well over 1500 ms, then the dialog, then Cancel
    // at 63 s. Until 28.11.2026 the watch stopped listening at 1500 ms and filed it as "did not appear".
    const w = watchDialog('oligo-table', 'native')
    vi.advanceTimersByTime(12_000)
    blur()
    vi.advanceTimersByTime(51_116)
    w.cancelled()
    expect(failures).toEqual([])
    expect(stepsOf()).toEqual(['requested', 'slow', 'focus-left', 'cancelled'])
    expect(dialogSteps()[2]).toMatchObject({ ms: 12_000, detail: 'the dialog appeared after 12000 ms' })
    expect(hasDialogFailure()).toBe(true) // the log rides along with the next report
    expect(summariseDialogSteps(dialogSteps())).toBe('1 dialog appeared late; the longest wait was 12000 ms ("oligo-table", native route).')
  })

  it('a dialog that appears after the give-up deadline is still recorded', () => {
    const w = watchDialog('folder', 'native')
    vi.advanceTimersByTime(NO_DIALOG_GIVE_UP + 5_000)
    blur()
    w.picked(1, 'folder')
    expect(failures).toHaveLength(1)
    expect(stepsOf()).toEqual(['requested', 'slow', 'no-dialog', 'focus-left', 'picked'])
    expect(dialogSteps().at(-1)?.detail).toBe('1 folder')
    expect(dialogSteps()[3].detail).toBe(`the dialog appeared after ${NO_DIALOG_GIVE_UP + 5_000} ms`)
  })

  it('a page without focus at the marks is no evidence either way: nothing is claimed', () => {
    // a window that never had focus (a hidden run, a background start) cannot lose it
    ;(globalThis as unknown as { document: unknown }).document = { hasFocus: () => false }
    const w = watchDialog('save-as', 'native')
    vi.advanceTimersByTime(NO_DIALOG_GIVE_UP + 10)
    w.cancelled()
    expect(failures).toEqual([])
    expect(stepsOf()).toEqual(['requested', 'cancelled'])
    expect(hasDialogFailure()).toBe(false)
  })

  it('a dialog in time carries no lateness', () => {
    const w = watchDialog('oligo-table', 'native')
    vi.advanceTimersByTime(NO_DIALOG_AFTER - 100)
    blur()
    vi.advanceTimersByTime(NO_DIALOG_GIVE_UP)
    w.picked(1)
    expect(stepsOf()).toEqual(['requested', 'focus-left', 'picked'])
    expect(dialogSteps()[1].detail).toBeUndefined()
    expect(hasDialogFailure()).toBe(false)
  })

  it('a dialog that is simply still open does not raise anything', () => {
    watchDialog('open-construct', 'native')
    blur()
    vi.advanceTimersByTime(60_000) // left open for a minute
    expect(failures).toEqual([])
  })

  it('picking files ends the attempt, and no later timer fires', () => {
    const w = watchDialog('open-construct', 'native')
    blur()
    w.picked(2)
    vi.advanceTimersByTime(NO_DIALOG_AFTER * 3)
    expect(failures).toEqual([])
    expect(dialogSteps().at(-1)?.detail).toBe('2 files')
  })

  it('a rejected call and a missing bridge are both recorded as failures', () => {
    watchDialog('oligo-table', 'native').failed('No handler registered')
    watchDialog('oligo-table', 'native').bridgeMissing('pickFiles is not a function')
    expect(failures).toHaveLength(2)
    expect(hasDialogFailure()).toBe(true)
  })
})

describe('the report the log turns into', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    installWindow()
    clearDialogSteps()
  })
  afterEach(() => {
    removeWindow()
    vi.useRealTimers()
  })

  it('leads with the CONTROL: a dialog that did work in the same session', () => {
    // This is the sentence that separates "this app is broken" from "no dialog works on this
    // machine" — the exact question left open twice now.
    const ok = watchDialog('save-as', 'native')
    blur()
    ok.picked(1)
    const bad = watchDialog('oligo-table', 'native')
    bad.cancelled() // instant, no focus → failure

    const text = summariseDialogSteps(dialogSteps())
    expect(text).toMatch(/1 attempt produced no dialog/)
    expect(text).toMatch(/oligo-table/)
    expect(text).toMatch(/A dialog DID open in the same session \(save-as/)
  })

  it('says so when nothing opened at all', () => {
    watchDialog('oligo-table', 'native').cancelled()
    expect(summariseDialogSteps(dialogSteps())).toMatch(/No dialog opened at all/)
  })

  it('names a slow attempt whose dialog was never seen', () => {
    const w = watchDialog('folder', 'native')
    vi.advanceTimersByTime(5_000)
    w.cancelled()
    expect(summariseDialogSteps(dialogSteps())).toBe(`1 attempt had no dialog after ${NO_DIALOG_AFTER} ms and none was seen to appear later.`)
  })

  it('is empty-safe and stays one line per step', () => {
    expect(formatDialogSteps([])).toBe('')
    expect(summariseDialogSteps([])).toBe('No failed or slow file-dialog attempt recorded.')
    watchDialog('open-construct', 'input').picked(1)
    expect(formatDialogSteps(dialogSteps()).split('\n')).toHaveLength(dialogSteps().length)
  })

  it('an ordinary session attaches nothing', () => {
    const w = watchDialog('open-construct', 'native')
    blur()
    w.picked(1)
    expect(hasDialogFailure()).toBe(false)
  })
})
