// The two switches of the Designer's view (07.12.2026): wrap off and the overview bar on until chosen, remembered in local storage, a damaged value falls back to the default.
import { beforeEach, describe, expect, it } from 'vitest'
import { installLocalStorageMock } from '../enzymes/localStorageMock'
import {
  OVERVIEW_BAR_KEY,
  WRAP_BLOCKS_KEY,
  overviewBarWords,
  readOverviewBar,
  readWrapBlocks,
  wrapBlocksWords,
  writeOverviewBar,
  writeWrapBlocks,
} from './designerViewSettings'

beforeEach(() => installLocalStorageMock())

describe('the Designer view settings', () => {
  it('start with the overview bar on and the blocks in one row', () => {
    expect(readOverviewBar()).toBe(true)
    expect(readWrapBlocks()).toBe(false)
  })
  it('are remembered', () => {
    writeWrapBlocks(true)
    writeOverviewBar(false)
    expect(readWrapBlocks()).toBe(true)
    expect(readOverviewBar()).toBe(false)
  })
  it('fall back to the default where the stored value is none of the two', () => {
    localStorage.setItem(WRAP_BLOCKS_KEY, JSON.stringify('yes'))
    localStorage.setItem(OVERVIEW_BAR_KEY, JSON.stringify(0))
    expect(readWrapBlocks()).toBe(false)
    expect(readOverviewBar()).toBe(true)
  })
  it('say their state in words', () => {
    expect(wrapBlocksWords(true)).toBe('Wrap blocks: on')
    expect(wrapBlocksWords(false)).toBe('Wrap blocks: off')
    expect(overviewBarWords(true)).toBe('Overview: on')
    expect(overviewBarWords(false)).toBe('Overview: off')
  })
})
