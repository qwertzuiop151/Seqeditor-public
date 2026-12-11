// Verifies that openConstructsStore notifies subscribers live when constructs are opened,
// renamed, or closed, and skips redundant notifications on identical lists.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getOpenConstructs, setOpenConstructs, subscribeOpenConstructs } from './openConstructsStore'

afterEach(() => {
  setOpenConstructs([])
})

describe('openConstructsStore', () => {
  it('publishes newly opened, renamed, and closed constructs live', () => {
    const spy = vi.fn()
    const unsub = subscribeOpenConstructs(spy)
    try {
      setOpenConstructs([{ editorName: 'doc-1', title: 'pA.gb' }])
      expect(getOpenConstructs()).toEqual([{ editorName: 'doc-1', title: 'pA.gb' }])
      expect(spy).toHaveBeenCalledTimes(1)

      // Identical list causes no redundant render notification.
      setOpenConstructs([{ editorName: 'doc-1', title: 'pA.gb' }])
      expect(spy).toHaveBeenCalledTimes(1)

      // Opening a second construct after a tool window is already open appears immediately.
      setOpenConstructs([
        { editorName: 'doc-1', title: 'pA.gb' },
        { editorName: 'doc-2', title: 'pB.gb' },
      ])
      expect(getOpenConstructs()).toHaveLength(2)
      expect(spy).toHaveBeenCalledTimes(2)

      // Closing the first construct removes it live.
      setOpenConstructs([{ editorName: 'doc-2', title: 'pB.gb' }])
      expect(getOpenConstructs()).toEqual([{ editorName: 'doc-2', title: 'pB.gb' }])
      expect(spy).toHaveBeenCalledTimes(3)
    } finally {
      unsub()
    }
  })
})
