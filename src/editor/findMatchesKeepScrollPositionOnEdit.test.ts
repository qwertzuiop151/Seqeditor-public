// Issue #253: refreshing search matches while Find is open must not reset matchNumber to 0 (which made OVE scroll the map back to the top when creating a primer or editing).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  dispatched: [] as Array<{ type: string; payload: unknown }>,
  updated: [] as unknown[],
  findTool: { isOpen: true, searchText: '', matchNumber: 3, highlightAll: true },
}))

vi.mock('@teselagen/ove', () => ({
  updateEditor: (_store: unknown, _ed: string, vals: unknown) => state.updated.push(vals),
}))
vi.mock('../ove/store', () => ({
  default: {
    dispatch: (a: { type: string; payload: unknown }) => {
      state.dispatched.push(a)
      if (a.type === 'updateSearchText') {
        state.findTool.searchText = a.payload as string
        state.findTool.matchNumber = 0
      } else if (a.type === 'updateMatchNumber') {
        state.findTool.matchNumber = a.payload as number
      }
    },
  },
}))
vi.mock('../ove/selectors', () => ({
  getSlice: () => ({ findTool: state.findTool }),
  getSeqData: () => ({ sequence: 'ACGT'.repeat(50), circular: true }),
}))
vi.mock('../ove/actions', () => ({
  oveActions: {
    updateSearchText: (payload: string) => ({ type: 'updateSearchText', payload }),
    updateMatchNumber: (payload: number) => ({ type: 'updateMatchNumber', payload }),
    toggleFindTool: () => ({ type: 'toggleFindTool', payload: undefined }),
    toggleHighlightAll: () => ({ type: 'toggleHighlightAll', payload: undefined }),
  },
}))

import { showMatches } from './findController'

describe('showMatches does not reset matchNumber to 0 (issue #253)', () => {
  beforeEach(() => {
    state.dispatched = []
    state.updated = []
    state.findTool = { isOpen: true, searchText: '', matchNumber: 3, highlightAll: true }
  })

  it('skips updateSearchText when searchText is already empty so matchNumber is not reset to 0, and sets matchNumber to -1 on keepPosition', () => {
    const hit = { kind: 'sequence' as const, start: 10, end: 15, bottomStrand: false, layerIndex: 0 }

    showMatches('ed', [hit])
    expect(state.findTool.matchNumber).toBe(3)
    expect(state.dispatched.some((a) => a.type === 'updateSearchText')).toBe(false)

    showMatches('ed', [hit], { keepPosition: true })
    expect(state.findTool.matchNumber).toBe(-1)
  })
})
