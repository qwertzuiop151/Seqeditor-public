import { describe, it, expect, beforeEach } from 'vitest'
import { installLocalStorageMock } from './localStorageMock'
import {
  getCustomEnzymes,
  mergeCustomEnzymes,
  getEnzymeGroups,
  upsertEnzymeGroup,
  getStoredFilter,
  setStoredFilter,
  clearStoredFilter,
  CUSTOM_ENZYMES_KEY,
  FILTER_KEY,
  INSTITUTE_GROUP_NAME,
} from './enzymeStorage'
import { buildEnzyme } from './enzymeData'
import { SPECIAL_FILTERS } from './specialFilters'
import type { FilterEntry } from './enzymeTypes'

beforeEach(() => installLocalStorageMock())

describe('enzymeStorage — displayed cut-site filter persistence (BL-06 critical)', () => {
  it('round-trips a filtered enzyme set through localStorage', () => {
    expect(getStoredFilter()).toBeNull()
    const set: FilterEntry[] = [
      { ...SPECIAL_FILTERS.single },
      { ...SPECIAL_FILTERS.type2s },
      { value: 'bsai', label: 'BsaI' },
      { value: 'ecori', label: 'EcoRI' },
    ]
    setStoredFilter(set)
    const restored = getStoredFilter()
    expect(restored).toEqual(set)
    // persisted under the app's own key
    expect(localStorage.getItem(FILTER_KEY)).toBeTruthy()
  })

  it('clearStoredFilter removes the persisted set', () => {
    setStoredFilter([{ value: 'bsai', label: 'BsaI' }])
    clearStoredFilter()
    expect(getStoredFilter()).toBeNull()
  })

  it('tolerates corrupt JSON without throwing', () => {
    localStorage.setItem(FILTER_KEY, '{not json')
    expect(getStoredFilter()).toBeNull()
  })
})

describe('enzymeStorage — custom enzymes (OVE-native key)', () => {
  it('merges custom enzymes under the OVE-native "customEnzymes" key', () => {
    const enz = buildEnzyme({ name: 'LabEnz', site: 'gaattc', topSnipOffset: 1, bottomSnipOffset: 5 })
    mergeCustomEnzymes({ labenz: enz })
    expect(getCustomEnzymes()['labenz'].name).toBe('LabEnz')
    // second merge preserves the first
    const enz2 = buildEnzyme({ name: 'LabEnz2', site: 'ggatcc', topSnipOffset: 1, bottomSnipOffset: 5 })
    mergeCustomEnzymes({ labenz2: enz2 })
    const all = getCustomEnzymes()
    expect(Object.keys(all).sort()).toEqual(['labenz', 'labenz2'])
    expect(localStorage.getItem(CUSTOM_ENZYMES_KEY)).toBeTruthy()
  })
})

describe('enzymeStorage — enzyme groups (OVE-native key)', () => {
  it('creates/replaces a named group', () => {
    upsertEnzymeGroup(INSTITUTE_GROUP_NAME, ['BsaI', 'BbsI', 'BsaI'])
    const groups = getEnzymeGroups()
    // de-duplicated
    expect(groups[INSTITUTE_GROUP_NAME]).toEqual(['BsaI', 'BbsI'])
  })
})
