// Tests workspace session persistence and restore: open construct maps, saved tool documents, unsaved Custom cloning / Designer drafts, active window focus, deduplication, and empty clear.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../enzymes/localStorageMock'
import type { Design } from '../designer/designTypes'
import { buildWorkspaceSession, readWorkspaceSession, saveWorkspaceSession, WORKSPACE_SESSION_KEY } from './workspaceSession'

beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()))
afterEach(() => vi.unstubAllGlobals())

describe('workspace session persistence', () => {
  it('saves file-backed windows, unsaved Custom cloning and Designer drafts, deduplicates paths, and tracks the focused window', () => {
    const design = { title: 'My design', boxes: [] } as unknown as Design
    const session = buildWorkspaceSession(
      [
        { id: 'doc-1', kind: 'sequence', title: 'pUC19.gb' },
        { id: 'doc-2', kind: 'sequence', title: 'pUC19.gb' }, // duplicate path
        { id: 'doc-3', kind: 'custom-cloning', title: 'Custom cloning' },
        { id: 'doc-4', kind: 'design', title: 'My design' },
        { id: 'doc-5', kind: 'digest', title: 'Digest' }, // ephemeral tool window without file -> skipped
      ],
      'doc-3',
      {
        filePathOf: (id) => (id === 'doc-1' ? 'F:\\Plasmids\\pUC19.gb' : id === 'doc-2' ? 'f:/plasmids/puc19.gb' : undefined),
        cloningDraftOf: (id) => (id === 'doc-3' ? '{"format":"seqeditor-cloning","version":1}' : null),
        designOf: (id) => (id === 'doc-4' ? design : undefined),
      },
    )
    expect(session.entries).toEqual([
      { kind: 'file', path: 'F:\\Plasmids\\pUC19.gb' },
      { kind: 'custom-cloning-draft', title: 'Custom cloning', text: '{"format":"seqeditor-cloning","version":1}' },
      { kind: 'design-draft', title: 'My design', design },
    ])
    expect(session.activeIndex).toBe(1)

    saveWorkspaceSession(session)
    expect(readWorkspaceSession()).toEqual(session)
  })

  it('clears the stored session when all windows are closed', () => {
    saveWorkspaceSession({ entries: [{ kind: 'file', path: 'F:\\Plasmids\\pUC19.gb' }], activeIndex: 0 })
    expect(localStorage.getItem(WORKSPACE_SESSION_KEY)).not.toBeNull()
    saveWorkspaceSession({ entries: [], activeIndex: -1 })
    expect(localStorage.getItem(WORKSPACE_SESSION_KEY)).toBeNull()
    expect(readWorkspaceSession()).toEqual({ entries: [], activeIndex: -1 })
  })
})
