// The next free numbers of an oligo list: taken = an oligo with that number in its name (the parser only returns rows that also have a sequence).
import { describe, expect, it } from 'vitest'
import { namesForNew, nextNames, numberingOf } from './oligoNumbering'

const oligo = (name: string) => ({ name, sequence: 'ACGTACGTACGTACGT' })
const list = (names: string[]) => names.map(oligo)

describe('numberingOf', () => {
  it('reads the prefix, the width and the taken numbers of a plain list (oDC001 .. oDC199)', () => {
    const n = numberingOf(list(Array.from({ length: 199 }, (_, i) => 'oDC' + String(i + 1).padStart(3, '0'))))!
    expect(n.prefix).toBe('oDC')
    expect(n.width).toBe(3)
    expect(n.taken.size).toBe(199)
    expect(nextNames(n, 3)).toEqual(['oDC200', 'oDC201', 'oDC202'])
  })

  it('is null for a list whose names carry no number', () => {
    expect(numberingOf(list(['forward', 'reverse']))).toBeNull()
    expect(numberingOf([])).toBeNull()
  })

  it('takes the commonest prefix, and counts a number as taken whatever prefix holds it', () => {
    // oLD38 and oLD39 sit in the list of oDC: a number is taken when ANY oligo carries it
    const n = numberingOf(list(['oDC001', 'oDC002', 'oDC003', 'oLD4', 'oLD5']))!
    expect(n.prefix).toBe('oDC')
    expect(nextNames(n, 2)).toEqual(['oDC006', 'oDC007'])
  })

  it('reads the number at the start of a name that goes on (oJF258_0954_seq is 258)', () => {
    const n = numberingOf(list(['oJF001_x', 'oJF002_y', 'oJF003']))!
    expect(n.taken.has(2)).toBe(true)
    expect(nextNames(n, 1)).toEqual(['oJF004'])
  })
})

describe('nextNames: the smallest free numbers', () => {
  it('fills a hole first and then goes on, skipping taken numbers', () => {
    const names = Array.from({ length: 1996 }, (_, i) => i + 1).filter((n) => n !== 1500).map((n) => 'oJF' + String(n).padStart(3, '0'))
    const n = numberingOf(list(names))!
    expect(nextNames(n, 3)).toEqual(['oJF1500', 'oJF1997', 'oJF1998'])
  })

  it('does not count a row that holds a number only: such a row is not an oligo and is not in the list at all', () => {
    // a list pre-filled to 1000 has only oDC001..oDC003 as oligos (name and sequence): the parser returns those three
    expect(nextNames(numberingOf(list(['oDC001', 'oDC002', 'oDC003']))!, 2)).toEqual(['oDC004', 'oDC005'])
  })

  it('pads to the narrowest width the prefix uses and grows past it', () => {
    const n = numberingOf(list(['oJF998', 'oJF999', 'oJF1000']))!
    expect(n.width).toBe(3)
    expect(nextNames(n, 2)).toEqual(['oJF001', 'oJF002'])
    const full = numberingOf(list(Array.from({ length: 1001 }, (_, i) => 'oJF' + String(i + 1).padStart(3, '0'))))!
    expect(nextNames(full, 2)).toEqual(['oJF1002', 'oJF1003'])
  })

  it('returns exactly the number asked for, none for zero', () => {
    const n = numberingOf(list(['oDC001']))!
    expect(nextNames(n, 0)).toEqual([])
    expect(nextNames(n, 5)).toHaveLength(5)
  })
})

// 03.11.2026: the app reported that 200 to 203 exist, but they do not. Four oligos were in the app's list as oDC200 to oDC203 (added there, not in the Excel
// file), the plan's four oligos have the SAME sequences, and a second "Number oligos" renamed them oDC204 to oDC207: the numbers counted as taken, the oligos were not recognised.
describe('namesForNew: an oligo the list already holds keeps its name', () => {
  // a different sequence for every number: n written in base 4 as bases, between fixed ends
  const seqOf = (n: number) => `ACGTGG${n.toString(4).padStart(8, '0').replace(/0/g, 'A').replace(/1/g, 'C').replace(/2/g, 'G').replace(/3/g, 'T')}TTCC`
  const mk = (n: number) => ({ name: `oDC${String(n).padStart(3, '0')}`, sequence: seqOf(n) })
  const list = [...Array.from({ length: 199 }, (_, i) => mk(i + 1)), mk(200), mk(201), mk(202), mk(203)] // 1..199 in the file, 200..203 added in the app
  const plan = [mk(200), mk(201), mk(202), mk(203)].map((o) => ({ sequence: o.sequence }))

  it('names the four after the numbers they have in the list, not after the next free ones', () => {
    expect(namesForNew(list, plan)).toEqual({ names: ['oDC200', 'oDC201', 'oDC202', 'oDC203'], reused: 4 })
  })

  it('is the same when it is pressed again, and in any case of the bases', () => {
    const once = namesForNew(list, plan)!
    expect(namesForNew(list, plan)).toEqual(once)
    expect(namesForNew(list, plan.map((p) => ({ sequence: p.sequence.toLowerCase() })))!.names).toEqual(once.names)
  })

  it('gives only the oligos the list does not hold the next free numbers, in the order of the plan', () => {
    const mixed = [{ sequence: 'TTTTCCCCAAAAGGGGTTTT' }, plan[1], { sequence: 'GGGGAAAACCCCTTTTGGGG' }, plan[0]]
    expect(namesForNew(list, mixed)).toEqual({ names: ['oDC204', 'oDC201', 'oDC205', 'oDC200'], reused: 2 })
  })

  it('an oligo that appears twice in a plan gets one name, and one number', () => {
    const twice = [{ sequence: 'TTTTCCCCAAAAGGGGTTTT' }, { sequence: 'TTTTCCCCAAAAGGGGTTTT' }, { sequence: 'GGGGAAAACCCCTTTTGGGG' }]
    expect(namesForNew(list, twice)).toEqual({ names: ['oDC204', 'oDC204', 'oDC205'], reused: 0 })
  })

  it('has nothing to number when the list has no numbered name, unless every oligo is already in it', () => {
    expect(namesForNew([{ name: 'primerA', sequence: 'ACGTACGTACGTACGT' }], [{ sequence: 'TTTTTTTTTTTTTTTT' }])).toBeNull()
    expect(namesForNew([{ name: 'primerA', sequence: 'ACGTACGTACGTACGT' }], [{ sequence: 'acgtacgtacgtacgt' }])).toEqual({ names: ['primerA'], reused: 1 })
  })
})

// Found 12.11.2026 on a real oligo list: one row (number 1500) holds an RNA oligo, DNA bases followed by three ribonucleotides marked riboG. The reader does not take that as an oligo (under
// 80 % plain bases), so 1500 looked free and was offered as the next name, while the file has a row with that name AND a sequence. The names of such rows travel beside the
// oligos (OligoTableParse.unreadNames) and take their numbers.
describe('a row whose sequence the reader does not take as an oligo still takes its number', () => {
  const names = Array.from({ length: 1996 }, (_, i) => i + 1).filter((n) => n !== 1500).map((n) => 'oJF' + String(n).padStart(3, '0'))

  it('without the name of that row 1500 looks free; with it the next names go on past the last one', () => {
    expect(nextNames(numberingOf(list(names))!, 2)).toEqual(['oJF1500', 'oJF1997'])
    expect(nextNames(numberingOf(list(names), ['oJF1500'])!, 2)).toEqual(['oJF1997', 'oJF1998'])
  })

  it('namesForNew passes them on', () => {
    expect(namesForNew(list(names), [{ sequence: 'TTTTGGGGCCCCAAAATTTT' }], ['oJF1500_riboG'])!.names).toEqual(['oJF1997'])
  })

  it('such names take numbers only: they do not vote for the prefix or the width, and a name without a number counts for nothing', () => {
    const n = numberingOf(list(['oDC001', 'oDC002']), ['x7', 'please fill in', 'oSR0003'])!
    expect(n.prefix).toBe('oDC')
    expect(n.width).toBe(3)
    expect([...n.taken].sort((a, b) => a - b)).toEqual([1, 2, 3, 7])
  })
})
