// The reaction of the Manual PCR view, as pure rules (review findings pcr1-08 = pcr2-08, the extra finding "pasting the same record twice", pcr2-07 and pcr2-11):
// adding primers never drops one without a trace, the same primer is in the reaction once however it came in, and the length a list shows is the length of the
// primer that is simulated.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { inSilicoPcr, type PcrPrimer } from './inSilicoPcr'
import { parsePrimers } from './parsePrimers'
import { addToReaction, MAX_REACTION_PRIMERS, nameTypedPrimers, primerKey, primerLength, reactionOf, whyNotAdded, type ReactionPrimer } from './pcrWorkbench'
import PcrManualPanel from './PcrView'
import { rowsToOligos } from '../../io/oligoTable'

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const dna = (len: number, seed: number): string => {
  const r = mulberry(seed)
  return Array.from({ length: len }, () => 'ACGT'[Math.floor(r() * 4)]).join('')
}
const comp = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c as 'A'] ?? 'N').join('')
/** `count` distinct primers of 24 nt. */
const primers = (from: number, count: number): PcrPrimer[] => Array.from({ length: count }, (_, i) => ({ name: `o${from + i}`, sequence: dna(24, 1000 + from + i) }))

describe('adding primers to a reaction (findings pcr1-08 / pcr2-08)', () => {
  it('below the cap everything is added; a primer that is in it already is not added again, whatever its cell looks like', () => {
    const held = primers(0, 100)
    const add = addToReaction(held, [...primers(100, 100), { name: held[0].name.toLowerCase(), sequence: `5'-${held[0].sequence}-3'` }])
    expect(add.added).toHaveLength(100)
    expect(add.refused).toEqual([])
    expect(add.next).toHaveLength(200)
  })

  it('what does not fit under the cap is NOT added, none of it: "Add all 200" on 300 chosen is refused as a whole and names what it refused (it used to take 100 and lose 100)', () => {
    const held = primers(0, 300)
    const add = addToReaction(held, primers(300, 200))
    expect(add.next).toEqual(held)
    expect(add.added).toEqual([])
    expect(add.refused).toHaveLength(200)
    // nothing vanished: every primer that was offered is in the reaction or in `refused`
    const accounted = new Set([...add.next, ...add.refused].map(primerKey))
    for (const p of primers(300, 200)) expect(accounted.has(primerKey(p))).toBe(true)
  })

  it('the cap itself is reached exactly: 300 + 100 = 400 fit, one more does not', () => {
    expect(MAX_REACTION_PRIMERS).toBe(400)
    expect(addToReaction(primers(0, 300), primers(300, 100)).next).toHaveLength(400)
    const full = addToReaction(primers(0, 300), primers(300, 100)).next
    const one = addToReaction(full, primers(400, 1))
    expect(one.next).toHaveLength(400)
    expect(one.refused).toHaveLength(1)
  })

  it('a pasted FASTA block of 450 records is refused as a whole (400 is the cap), and one of 400 is taken', () => {
    const fasta = (n: number) => primers(0, n).map((p) => `>${p.name}\n${p.sequence}`).join('\n')
    expect(parsePrimers(fasta(450))).toHaveLength(450)
    expect(addToReaction([], parsePrimers(fasta(450))).added).toEqual([])
    expect(addToReaction([], parsePrimers(fasta(450))).refused).toHaveLength(450)
    expect(addToReaction([], parsePrimers(fasta(400))).added).toHaveLength(400)
  })

  it('says why in words for the tooltip of the disabled control, and says nothing when it fits', () => {
    expect(whyNotAdded(300, 100)).toBeNull()
    expect(whyNotAdded(300, 101)).toBe('The reaction holds at most 400 primers. It holds 300; 101 more would exceed that.')
    expect(whyNotAdded(400, 1)).toMatch(/at most 400 primers/)
  })
})

describe('the same primer twice (the extra finding of pcr1-08: pasting the same record twice)', () => {
  const T = dna(3000, 7)
  const fwd = T.slice(100, 125)
  const rev = comp(T.slice(1000, 1025))

  it('a pasted block that holds one record twice adds it once, and the PCR of the reaction is the PCR of the two primers (2 sites, 1 product)', () => {
    const add = addToReaction([], parsePrimers(`>oF\n${fwd}\n>oR\n${rev}\n>oF\n${fwd}`))
    expect(add.added.map((p) => p.name)).toEqual(['oF', 'oR'])
    const r = inSilicoPcr(T, true, add.next, { k: 12 })
    expect(r.sites).toHaveLength(2)
    expect(r.amplicons).toHaveLength(1)
  })

  it('"Add all matches" of a list that holds an oligo twice adds it once', () => {
    const list = primers(0, 3)
    expect(addToReaction([], [...list, list[1]]).next).toHaveLength(3)
  })
})

describe('the reaction as it is listed and simulated (finding pcr2-07, the map primer and the table oligo)', () => {
  const T = dna(3000, 11)
  const tail = 'GGATCCGGATCC'
  const full = tail + T.slice(1000, 1025) // the oligo as ordered: 12 nt tail + 25 nt annealing part
  const onMap = T.slice(1000, 1025) // what the map holds of it: the binding bases
  const rev = comp(T.slice(2000, 2025))
  const table = [{ name: 'oX', sequence: full }]

  it('a map primer and the table oligo of the same name are ONE primer once the map primer is completed from the table: 2 sites and the one product, not 3 sites and two', () => {
    const selected: ReactionPrimer[] = [{ name: 'oX', sequence: onMap, fromMap: true }, { name: 'oX', sequence: full }, { name: 'oR', sequence: rev, fromMap: true }]
    const reaction = reactionOf(selected, table)
    expect(reaction.map((e) => e.primer.name)).toEqual(['oX', 'oR'])
    expect(reaction[0].primer.sequence).toBe(full)
    expect(reaction[0].sources).toEqual([selected[0], selected[1]]) // removing the entry removes both
    const r = inSilicoPcr(T, true, reaction.map((e) => e.primer), { k: 12 })
    expect(r.sites).toHaveLength(2)
    expect(r.amplicons.map((a) => a.length)).toEqual([37 + 25 - 1 + (2001 - 1025)])
  })

  it('two different primers under one name stay two, told apart by name; a list of distinct primers is as it was', () => {
    const other = dna(24, 99)
    const reaction = reactionOf([{ name: 'oX', sequence: full }, { name: 'oX', sequence: other }, { name: 'oR', sequence: rev }], [])
    expect(reaction.map((e) => e.primer.name)).toEqual(['oX', 'oX (2)', 'oR'])
    expect(reaction.map((e) => e.sources.length)).toEqual([1, 1, 1])
  })

  it('a primer that is no map primer is not touched by a table that holds its name', () => {
    const reaction = reactionOf([{ name: 'oX', sequence: onMap }], table)
    expect(reaction[0].primer.sequence).toBe(onMap)
  })
})

describe('the length a list shows (finding pcr2-11)', () => {
  it('is the number of bases the PCR simulates, not the number of characters of the table cell', () => {
    const bare = dna(22, 5)
    const parsed = rowsToOligos([
      ['Oligo Name', "Sequence 5'-3'"],
      ['oPlain', bare],
      ['oNotation', `5'-${bare}-3'`],
      ['oBlocks', `${bare.slice(0, 10)} ${bare.slice(10, 20)} ${bare.slice(20)}`],
    ]).oligos
    expect(parsed.map((o) => o.sequence.length)).not.toEqual([22, 22, 22]) // the cells are kept as they are written
    expect(parsed.map(primerLength)).toEqual([22, 22, 22])
  })

  // The entries of the search list and the typed primer print their lengths too: primerMatchListPrintsTheLengthInBasesOfEveryEntryAndNamesTheReasonOfAnEmptyList.test.ts (review finding pcrt-04: this test used to claim both).
  it('is what the real panel prints for every primer of the reaction', () => {
    const bare = dna(22, 5)
    const T = dna(3000, 7)
    const parsed = rowsToOligos([
      ['Oligo Name', "Sequence 5'-3'"],
      ['oPlain', bare],
      ['oNotation', `5'-${bare}-3'`],
      ['oBlocks', `${bare.slice(0, 10)} ${bare.slice(10, 20)} ${bare.slice(20)}`],
    ]).oligos
    const html = renderToStaticMarkup(
      createElement(PcrManualPanel, { sequence: T, circular: true, k: 12, tableOligos: parsed, selected: parsed, setSelected: () => undefined, api: {} as never }),
    )
    const shown = [...html.matchAll(/<span[^>]*>([^<]*)<\/span><span[^>]*>(\d+) nt<\/span><button/g)].map((m) => [m[1], Number(m[2])])
    expect(shown).toEqual([['oPlain', 22], ['oNotation', 22], ['oBlocks', 22]])
  })

  it('a full reaction disables "Pick from map" and says why in its tooltip; one with room does not', () => {
    const T = dna(3000, 7)
    const render = (selected: PcrPrimer[]) =>
      renderToStaticMarkup(
        createElement(PcrManualPanel, { sequence: T, circular: true, k: 12, tableOligos: [], selected, setSelected: () => undefined, api: {} as never }),
      )
    const pickButton = (html: string) => /<button[^>]*>Pick from map<\/button>/.exec(html)?.[0] ?? ''
    const full = pickButton(render(primers(0, MAX_REACTION_PRIMERS)))
    expect(full).toContain('disabled')
    expect(full).toContain('The reaction holds at most 400 primers. It holds 400; 1 more would exceed that.')
    const roomy = pickButton(render(primers(0, 3)))
    expect(roomy).not.toContain('disabled')
    expect(roomy).toContain('Add a primer by clicking it on the map')
  })

  it('a typed primer is named, counted in bases and kept once', () => {
    const typed = nameTypedPrimers(parsePrimers(dna(22, 5)), [])
    expect(typed.map((p) => [p.name, primerLength(p)])).toEqual([['Primer 1', 22]])
  })
})
