// The label a part carries in the overviews of the Custom cloning window (partLabels.ts): "PCR 3" by the place of the part in the list, "Part 3" where no PCR makes it, and the texts of the planners (the title of
// a junction, its note "last 20 bases of X, carried by ...") told by those labels where they hold the names of parts. A label is never put on the wrong part: a name two parts share stays as it is, a name is found
// only as a whole, and only the two molecule names of a junction are looked at in its note.
import { describe, expect, it } from 'vitest'
import { labelledName, labelledPartsOf, labelledWhere, partLabel, segmentsOfName, textOfSegments } from './partLabels'

const list = [
  { id: 'p1', name: 'S1' },
  { id: 'p2', name: 'Linker', madeBy: 'annealed' },
  { id: 'p3', name: 'S3' },
  { id: 'p4', name: 'Module5.1_pDC144_Gibson (1 .. 2108).dna 1-2503' },
]

describe('the label of a part', () => {
  it('is PCR n by its place in the list, and Part n where no PCR makes it (annealed oligos, a short part carried on a primer)', () => {
    expect(partLabel(0)).toBe('PCR 1')
    expect(partLabel(4, { madeBy: 'overlap' })).toBe('PCR 5') // overlap extension is amplified with its two outer primers
    expect(partLabel(1, { madeBy: 'annealed' })).toBe('Part 2')
    expect(partLabel(2, { carried: true })).toBe('Part 3')
    expect(labelledPartsOf(list, new Set(['p3'])).map((p) => p.label)).toEqual(['PCR 1', 'Part 2', 'Part 3', 'PCR 4'])
  })

  it('is not given to a part whose name another part shares, or that has none: a text with that name keeps it', () => {
    const parts = [
      { id: 'a', name: 'Insert' },
      { id: 'b', name: 'S1' },
      { id: 'c', name: 'Insert' },
      { id: 'd', name: '' },
      { id: 'e' },
    ]
    const labelled = labelledPartsOf(parts, new Set())
    expect(labelled.map((p) => p.id)).toEqual(['b'])
    expect(labelled[0].label).toBe('PCR 2') // by the place in the list, whichever parts are left out
    expect(labelledName('Insert | S1', labelled)).toBe('Insert | PCR 2')
  })
})

describe('the names of the parts in the name of a molecule', () => {
  const labelled = labelledPartsOf(list, new Set(['p2']))

  it('a molecule of one part is that part, one of several parts and a half of a carried part tell each part by its label and keep the rest', () => {
    expect(labelledName('S1', labelled)).toBe('PCR 1')
    expect(labelledName('S1 + Linker (1 of 2)', labelled)).toBe('PCR 1 + Part 2 (1 of 2)')
    expect(labelledName('Linker (2 of 2) + S3', labelled)).toBe('Part 2 (2 of 2) + PCR 3')
    expect(labelledName('S1 + Linker + S3', labelled)).toBe('PCR 1 + Part 2 + PCR 3')
  })

  it('finds a name with spaces, dots and brackets, and gives the parts of it as the stretches of the molecule name', () => {
    expect(labelledName(list[3].name, labelled)).toBe('PCR 4')
    const segments = segmentsOfName('S1 + Linker (1 of 2)', labelled)
    expect(segments).toEqual([{ part: labelled[0] }, { text: ' + ' }, { part: labelled[1] }, { text: ' (1 of 2)' }])
    expect(textOfSegments(segments)).toBe('PCR 1 + Part 2 (1 of 2)')
  })

  it('takes the longer name where one contains another, and a name only as a whole word', () => {
    const parts = labelledPartsOf(
      [
        { id: 'a', name: 'Backbone' },
        { id: 'b', name: 'Backbone 2' },
        { id: 'c', name: 'S1' },
      ],
      new Set(),
    )
    expect(labelledName('Backbone 2 | Backbone', parts)).toBe('PCR 2 | PCR 1')
    expect(labelledName('S10 | S1 | xS1', parts)).toBe('S10 | PCR 3 | xS1')
  })

  it('leaves a name that is no part, and a list that is empty, as they are', () => {
    expect(labelledName('P1 + P2', labelled)).toBe('P1 + P2')
    expect(labelledName('S1 + Linker', [])).toBe('S1 + Linker')
    expect(segmentsOfName('', labelled)).toEqual([{ text: '' }])
  })
})

describe('the note of a junction', () => {
  const labelled = labelledPartsOf(list, new Set())
  const junction = (leftPart: string, rightPart: string, where: string) => ({ leftPart, rightPart, where })

  it('tells the two molecules in it by labels, however often each is named', () => {
    expect(labelledWhere(junction('S1', 'S3', 'last 20 bases of S1, carried by the forward primer of S3'), labelled)).toBe('last 20 bases of PCR 1, carried by the forward primer of PCR 3')
    expect(labelledWhere(junction('S1', 'S3', 'first 20 bases of S3, carried by the reverse primer of S1'), labelled)).toBe('first 20 bases of PCR 3, carried by the reverse primer of PCR 1')
    expect(labelledWhere(junction('S1', 'S3', 'last 4 bases of S1 and first 3 of S3'), labelled)).toBe('last 4 bases of PCR 1 and first 3 of PCR 3')
  })

  it('tells a molecule of several parts by the labels of its parts', () => {
    expect(labelledWhere(junction('S1 + Linker (1 of 2)', 'Linker (2 of 2) + S3', 'last 20 bases of S1 + Linker (1 of 2), carried by the forward primer of Linker (2 of 2) + S3'), labelled)).toBe(
      'last 20 bases of PCR 1 + Part 2 (1 of 2), carried by the forward primer of Part 2 (2 of 2) + PCR 3',
    )
  })

  it('looks at the two molecule names only: the words around them are never taken for a part, though a part is called that', () => {
    const odd = labelledPartsOf([{ id: 'a', name: 'primer' }, { id: 'b', name: 'bases' }, { id: 'c', name: 'S1' }, { id: 'd', name: 'S3' }], new Set())
    expect(labelledWhere(junction('S1', 'S3', 'last 20 bases of S1, carried by the forward primer of S3'), odd)).toBe('last 20 bases of PCR 3, carried by the forward primer of PCR 4')
  })
})
