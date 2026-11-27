// Regression test for a bug that cost three rounds of "it still doesn't work" (2026-07-23):
// the tool wired the view's open callback as `(file) => api.openExistingFile(file)`, which
// silently DROPPED the second argument — the search hit's range and source key. Clicking a result
// therefore opened the construct but never selected the find, and the "already open" de-dup could
// never match. TypeScript cannot catch this: a function declared with fewer parameters is
// assignable to one with more.
//
// So we assert the contract at the seam: whatever the tool hands the view MUST forward every
// argument through to the ToolResultApi.
import { describe, it, expect, vi } from 'vitest'
import type { ReactElement } from 'react'

// Stub the view: this test is about the WIRING, and importing the real component would pull in
// OVE's stylesheet, which the node test environment can't load.
vi.mock('./LibrarySearchView', () => ({ default: () => null }))

import { librarySearchTool } from './librarySearchTool'
import type { ToolResultApi } from '../tools/toolTypes'

describe('librarySearchTool wiring', () => {
  const renderWithSpy = () => {
    const openExistingFile = vi.fn()
    const api: ToolResultApi = { openFile: vi.fn(), openExistingFile, replaceRange: vi.fn(), selectRange: vi.fn(), pickPrimerFromMap: vi.fn(), openToolResult: vi.fn() }
    const el = librarySearchTool.renderResult({}, api) as ReactElement<{
      onOpenFile: (file: File, opts?: { select?: { start: number; end: number }; sourceKey?: string }) => void
    }>
    return { el, openExistingFile }
  }

  it('forwards BOTH arguments (file AND the hit range/source key) to the api', () => {
    const { el, openExistingFile } = renderWithSpy()
    const file = new File(['x'], 'pDC128.gb')
    const opts = { select: { start: 100, end: 200 }, sourceKey: '0:pDC128.gb' }
    el.props.onOpenFile(file, opts)
    expect(openExistingFile).toHaveBeenCalledTimes(1)
    expect(openExistingFile).toHaveBeenCalledWith(file, opts)
  })

  it('still works when no range is given (plain open)', () => {
    const { el, openExistingFile } = renderWithSpy()
    const file = new File(['x'], 'plain.gb')
    el.props.onOpenFile(file)
    expect(openExistingFile).toHaveBeenCalledWith(file)
  })

  it('declares itself as needing no focused document (launchable with nothing open)', () => {
    expect(librarySearchTool.needsDoc).toBe(false)
  })
})
