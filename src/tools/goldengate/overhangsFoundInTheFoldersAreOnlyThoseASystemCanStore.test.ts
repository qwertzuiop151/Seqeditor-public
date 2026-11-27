// Settings editor of a Golden Gate system, "Add overhangs found in the folders": a row it adds is stored as it stands. Whole-app review stage 2, gg-06: a plasmid whose overhang reads
// ACNT (an unknown base in the file) put "ACNT" into a row, and Save kept "ACT", an overhang of 3 bases for an enzyme that leaves 4, without a word. A system holds bases only (A, C, G, T:
// `cleanOverhang`), so an overhang with another letter is no overhang a system can name or match; it is not offered as a row. The window cannot be mounted in the node test environment:
// this is the part of it that decides, and a source guard that the editor uses it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { overhangsInFolder } from './fragmentIndex'
import { cleanOverhang, overhangRowsToAdd } from './overhangSystems'
import { BSAI, OH, entry, filler } from './syntheticParts'

const recordOf = (name: string, left: string, right: string, seed: number): SearchRecord => {
  const p = entry(name, left, filler(100, seed), right, seed)
  return { folderIdx: 0, folderName: 'kit', rel: `${name}.gb`, displayName: `${name}.gb`, comments: [], circular: true, length: p.sequence.length, sequence: p.sequence, features: [] }
}

describe('the overhangs offered as rows', () => {
  it('are the ones a system can hold: bases only, none of them already a row', () => {
    expect(overhangRowsToAdd(['ACCT', 'ACNT', 'AACA', 'GGCT'], new Set(['AACA']))).toEqual(['ACCT', 'GGCT'])
  })

  it('leave out an overhang with an ambiguity code or any other letter, so that Save stores every row as it stands', () => {
    const found = ['ACCT', 'ACNT', 'RCCT', 'AC-T', 'ACUT', 'acct', '']
    const rows = overhangRowsToAdd(found, new Set())
    expect(rows).toEqual(['ACCT'])
    expect(rows.every((o) => cleanOverhang(o) === o)).toBe(true)
  })

  it('come from a folder whose plasmid carries an unknown base in its overhang as the folder reader gives them (control), without that overhang', () => {
    const records = [recordOf('pProm', OH.A, OH.B, 1), recordOf('pTag', OH.B, OH.C, 2), recordOf('pDegenerate', 'ACNT', OH.B, 4)]
    const found = overhangsInFolder(records, BSAI)
    expect(found).toContain('ACNT') // the reader reports what the folder carries
    expect(overhangRowsToAdd(found, new Set())).not.toContain('ACNT')
    expect(overhangRowsToAdd(found, new Set())).toEqual(expect.arrayContaining([OH.A, OH.B, OH.C]))
  })
})

describe('the settings editor', () => {
  const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')

  it('adds the rows of the folders through overhangRowsToAdd', () => {
    expect(view).toMatch(/overhangRowsToAdd\(overhangsInFolder\(records, enzymeDef\), have\)/)
  })
})
