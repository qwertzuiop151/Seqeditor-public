// UI prototype D1 (28.11.2026): a window without enzymes offers the set chosen last for any construct; it is never applied by itself.
import { beforeEach, describe, expect, it } from 'vitest'
import { installLocalStorageMock } from './localStorageMock'
import { lastChosenSelection, saveConstructSelection } from './enzymeSelectionStore'

installLocalStorageMock()
beforeEach(() => localStorage.clear())

describe('lastChosenSelection', () => {
  it('nothing chosen ever: nothing to offer', () => expect(lastChosenSelection()).toBeNull())
  it('the most recently written non-empty set wins; a construct cleared later does not hide it', () => {
    saveConstructSelection('a', [{ value: 'ecori', label: 'EcoRI' }], 100)
    saveConstructSelection('b', [{ value: 'bamhi', label: 'BamHI' }, { value: 'xhoi', label: 'XhoI' }], 200)
    saveConstructSelection('c', [], 300)
    expect(lastChosenSelection()?.map((e) => e.label)).toEqual(['BamHI', 'XhoI'])
  })
})
