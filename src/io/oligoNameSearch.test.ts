// issue #138, revised in the module review 2026-10-10: the name field FILTERS THE HIT LIST, it does
// not re-match the table, and it prints no sentence about oligos that are not in the list. The last
// block is the inverted assertion for the removed message, so it cannot come back.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as nameSearch from './oligoNameSearch'
import { filterHitsByName } from './oligoNameSearch'

const HITS = [
  { name: 'oJF1960', start: 10 },
  { name: 'oJF224_NpmA_R_Gi', start: 40 },
  { name: 'oDC0012_psbA_F', start: 90 },
  { name: 'oJF1960', start: 300 },
]

describe('filterHitsByName', () => {
  it('passes every hit through when nothing is typed', () => {
    expect(filterHitsByName(HITS, '   ')).toHaveLength(4)
  })

  it('keeps every site of the named oligo, ignoring case', () => {
    expect(filterHitsByName(HITS, 'jf1960').map((h) => h.start)).toEqual([10, 300])
  })

  it('ANDs the terms, so the order they are typed in does not matter', () => {
    expect(filterHitsByName(HITS, '1960 jf').map((h) => h.name)).toEqual(['oJF1960', 'oJF1960'])
    expect(filterHitsByName(HITS, 'psbA 0012').map((h) => h.name)).toEqual(['oDC0012_psbA_F'])
  })

  it('returns an empty list for a name among none of the hits', () => {
    expect(filterHitsByName(HITS, 'oXX999')).toEqual([])
  })
})

describe('no message about oligos outside the list (removed 2026-10-10)', () => {
  it('the module exports no sentence builder any more', () => {
    expect(Object.keys(nameSearch)).not.toContain('describeNameSearch')
    expect(Object.keys(nameSearch)).not.toContain('searchOligosByName')
  })

  it('the dialog neither re-matches by name nor tries the named oligos with their 3′ end', () => {
    const src = readFileSync(new URL('../workspace/AnnotatePrimersDialog.tsx', import.meta.url), 'utf8')
    expect(src).not.toMatch(/describeNameSearch|tailBinders|searchOligosByName/)
    expect(src).not.toMatch(/do(es)? not bind/)
    expect(src).toMatch(/filterHitsByName\(/)
  })
})
