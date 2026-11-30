// The switch "Annotate part" of the Golden Gate window (issue #219, 29.11.2026): a chosen part can be left out as the feature that the product writes for every part, named after its plasmid; the annotations of the
// plasmid stay either way. The choice is kept with the chosen part (chosenParts.ts) and reaches the product as a set of part ids (`productOf(ring, label, name, unmarked)`).
// Expected values follow from the arrangement written here: a backbone and an insert plasmid, so a ring of TWO parts and two markers; the insert carries one annotation at a place of its own.
import { describe, expect, it } from 'vitest'
import { digestPart, productOf, solveRings, type SourceFeature } from './assemble'
import { chosenOfId, idsOfChosen, unmarkedIdsOfChosen, withChosen, withMarkingOf, withoutChosen, type ChosenPart } from './chosenParts'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

const INSERT_AT = 300 + 6 + 1 + 4 // the first base of the insert of an entry plasmid (backbone, site, pad, overhang)
const GFP: SourceFeature = { name: 'gfp', type: 'CDS', start: INSERT_AT + 20, end: INSERT_AT + 59, strand: 1, qualifiers: { gene: ['gfp'] } }

function ring() {
  const insert = entry('pInsert', OH.A, filler(140, 21), OH.B, 22, BSAI, [GFP])
  const { rings } = solveRings([digestPart(dest('pBackbone', OH.A, OH.B, 23).part, BSAI), digestPart(insert, BSAI)], BSAI)
  return rings.find((r) => r.sites === 0)!
}

const isMarker = (f: { notes: Record<string, string[]> }) => (f.notes.note ?? []).some((n) => n.startsWith('assembly part '))

describe('productOf with a set of parts that are not written as a feature of their own', () => {
  const r = ring()
  const all = productOf(r, (o) => o, 'p')
  const markersOf = (p: typeof all) => p.features.filter(isMarker).map((f) => f.name)

  it('writes one marker per part, named after its plasmid, when nothing is switched off (as before)', () => {
    expect(r.placements).toHaveLength(2) // control: a ring of the backbone and the insert
    expect(markersOf(all).sort()).toEqual(['pBackbone', 'pInsert'])
    expect(markersOf(productOf(r, (o) => o, 'p', new Set()))).toEqual(markersOf(all))
  })

  it('leaves out exactly the marker of a part that is switched off', () => {
    expect(markersOf(productOf(r, (o) => o, 'p', new Set(['pInsert'])))).toEqual(['pBackbone'])
    expect(markersOf(productOf(r, (o) => o, 'p', new Set(['pBackbone'])))).toEqual(['pInsert'])
    expect(markersOf(productOf(r, (o) => o, 'p', new Set(['pBackbone', 'pInsert'])))).toEqual([])
  })

  it('keeps every annotation of the plasmids, at the same place, whether or not the marker is written', () => {
    const rest = (p: typeof all) => p.features.filter((f) => !isMarker(f))
    expect(rest(all).map((f) => f.name)).toEqual(['gfp'])
    expect(rest(productOf(r, (o) => o, 'p', new Set(['pInsert'])))).toEqual(rest(all))
    expect(rest(productOf(r, (o) => o, 'p', new Set(['pBackbone', 'pInsert'])))).toEqual(rest(all))
  })

  it('does not move the sequence, and a set that names no part of the ring changes nothing', () => {
    expect(productOf(r, (o) => o, 'p', new Set(['pInsert'])).sequence).toBe(all.sequence)
    expect(productOf(r, (o) => o, 'p', new Set(['not in this ring']))).toEqual(all)
  })

  it('the marker that stays still names its place: the part number counts the ring, not the markers written', () => {
    const only = productOf(r, (o) => o, 'p', new Set(['pBackbone'])).features.find(isMarker)!
    const place = r.placements.findIndex((p) => p.part.id === 'pInsert') + 1
    expect(only.notes.note![0]).toMatch(new RegExp(`^assembly part ${place} of 2;`))
  })
})

describe('the switch is kept with the chosen part', () => {
  const FOLDERS = ['F:/kit', 'F:/more']
  const chosen: ChosenPart[] = [{ folder: 'F:/kit', rel: 'a.gb' }, { folder: 'F:/more', rel: 'b.gb' }]

  it('the ids of the parts switched off are those of the chosen parts that carry the flag, in the ids the lists use', () => {
    expect(idsOfChosen(chosen, FOLDERS)).toEqual(['0:a.gb', '1:b.gb'])
    expect([...unmarkedIdsOfChosen(chosen, FOLDERS)]).toEqual([])
    const off = withMarkingOf(chosen, '1:b.gb', FOLDERS, true)
    expect([...unmarkedIdsOfChosen(off, FOLDERS)]).toEqual(['1:b.gb'])
    expect(off[0]).toEqual({ folder: 'F:/kit', rel: 'a.gb' }) // the other part is untouched
  })

  it('switching on again takes the flag away, not just sets it false', () => {
    const off = withMarkingOf(chosen, '0:a.gb', FOLDERS, true)
    const on = withMarkingOf(off, '0:a.gb', FOLDERS, false)
    expect(on).toEqual(chosen)
    expect('unmarked' in on[0]).toBe(false)
  })

  it('an id that names no chosen part leaves the list as it is', () => {
    expect(withMarkingOf(chosen, '0:never-chosen.gb', FOLDERS, true)).toEqual(chosen)
    expect(withMarkingOf(chosen, '9:nowhere.gb', FOLDERS, true)).toEqual(chosen)
  })

  it('a part taken out and chosen again is a new choice, written by default', () => {
    const off = withMarkingOf(chosen, '0:a.gb', FOLDERS, true)
    const again = withChosen(withoutChosen(off, '0:a.gb', FOLDERS), '0:a.gb', FOLDERS)
    expect(again.find((c) => c.rel === 'a.gb')).toEqual({ folder: 'F:/kit', rel: 'a.gb' })
    expect(chosenOfId('0:a.gb', FOLDERS)).toEqual({ folder: 'F:/kit', rel: 'a.gb' })
  })

  it('a part of a folder that left the set has no id, so its flag stands for nothing', () => {
    const off = withMarkingOf(chosen, '1:b.gb', FOLDERS, true)
    expect([...unmarkedIdsOfChosen(off, ['F:/kit'])]).toEqual([])
  })
})
