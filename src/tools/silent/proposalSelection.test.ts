// The rule behind the single Apply button in the silent-mutations window (2026-08-28).
//
// It is tested here rather than scanned in the view because the failure it prevents is invisible on
// screen: two proposals for the SAME site both applied would rewrite one codon twice, the second
// edit winning silently, and the result would still look like a list of tidy single-base changes.
import { describe, it, expect } from 'vitest'
import {
  choiceAfterToggle,
  defaultSelection,
  rowKeyOf,
  selectedRowsOf,
  selectedSiteCountOf,
  selectionInForce,
  siteKeyOf,
  toggleSelection,
  type ProposalRow,
} from './proposalSelection'

const row = (label: string, siteStart: number, siteEnd: number, changedBases = 1): ProposalRow => ({
  motifLabel: label,
  proposal: { siteStart, siteEnd, changedBases },
})

// Two sites of BamHI, the first with two alternative ways of destroying it (cheapest first, the
// order the view sorts in), plus one BsaI site.
const ROWS: ProposalRow[] = [
  row('BamHI', 100, 105, 1), // 0  site A, cheapest
  row('BsaI', 400, 405, 1), // 1  site C
  row('BamHI', 100, 105, 2), // 2  site A, alternative
  row('BamHI', 220, 225, 2), // 3  site B
]

describe('what is ticked by default', () => {
  it('removing: one row per site, and it is the cheapest one', () => {
    const picked = defaultSelection(ROWS, 'remove')
    expect(picked.size).toBe(3)
    expect(picked.has(rowKeyOf(ROWS[0], 0))).toBe(true) // site A: the 1-base way
    expect(picked.has(rowKeyOf(ROWS[2], 2))).toBe(false) // not the 2-base alternative
    expect(selectedSiteCountOf(selectedRowsOf(ROWS, picked))).toBe(3)
  })

  it('introducing: nothing — creating every candidate site is never the request', () => {
    expect(defaultSelection(ROWS, 'introduce').size).toBe(0)
  })

  it('and the GC goal does not use this at all', () => {
    expect(defaultSelection(ROWS, 'gc').size).toBe(0)
  })
})

describe('ticking and unticking', () => {
  it('a second way to change the SAME site replaces the first', () => {
    let picked = defaultSelection(ROWS, 'remove')
    picked = toggleSelection(ROWS, picked, 2) // the other BamHI@100 proposal
    expect(picked.has(rowKeyOf(ROWS[2], 2))).toBe(true)
    expect(picked.has(rowKeyOf(ROWS[0], 0))).toBe(false)
    // ...and the OTHER sites are untouched by that swap.
    expect(picked.has(rowKeyOf(ROWS[1], 1))).toBe(true)
    expect(picked.has(rowKeyOf(ROWS[3], 3))).toBe(true)
    expect(selectedSiteCountOf(selectedRowsOf(ROWS, picked))).toBe(3)
  })

  it('never selects two rows for one site, whatever the order of clicks', () => {
    let picked = new Set<string>()
    for (const i of [0, 2, 0, 2, 2, 0]) picked = toggleSelection(ROWS, picked, i)
    const sites = selectedRowsOf(ROWS, picked).map(siteKeyOf)
    expect(new Set(sites).size).toBe(sites.length)
  })

  it('clicking a ticked row unticks it, leaving the site with nothing selected', () => {
    let picked = defaultSelection(ROWS, 'remove')
    picked = toggleSelection(ROWS, picked, 3)
    expect(selectedSiteCountOf(selectedRowsOf(ROWS, picked))).toBe(2)
  })

  it('is immutable — the previous set is not modified', () => {
    const before = defaultSelection(ROWS, 'remove')
    const snapshot = new Set(before)
    toggleSelection(ROWS, before, 2)
    expect(before).toEqual(snapshot)
  })

  it('an index off the end changes nothing', () => {
    const before = defaultSelection(ROWS, 'remove')
    expect(toggleSelection(ROWS, before, 99)).toBe(before)
  })
})

describe('identity', () => {
  it('two proposals for one site share a site key and differ in row key', () => {
    expect(siteKeyOf(ROWS[0])).toBe(siteKeyOf(ROWS[2]))
    expect(rowKeyOf(ROWS[0], 0)).not.toBe(rowKeyOf(ROWS[2], 2))
  })

  it('the same span under a DIFFERENT motif is a different site', () => {
    expect(siteKeyOf(row('BamHI', 100, 105))).not.toBe(siteKeyOf(row('BsaI', 100, 105)))
  })

  it('identical proposals at one position stay separately tickable', () => {
    const twins = [row('BamHI', 100, 105), row('BamHI', 100, 105)]
    expect(rowKeyOf(twins[0], 0)).not.toBe(rowKeyOf(twins[1], 1))
    // ...but they are the same SITE, so only one survives a tick.
    let picked = toggleSelection(twins, new Set<string>(), 0)
    picked = toggleSelection(twins, picked, 1)
    expect(picked.size).toBe(1)
  })
})

// The ticks belong to the rows they were made on. They used to be a state that an effect set to the default of the new rows AFTER the render in which the rows changed, so for one render
// the old ticks were read against the new rows (the keys name a row by motif, site and place in the list, and a key can fit a row of the other list).
describe('the selection in force follows the rows it was made on', () => {
  const asOf = (rows: ProposalRow[]) => defaultSelection(rows, 'remove')
  const sorted = (picked: Set<string>) => [...picked].sort()

  it('with no choice it is the default of the rows', () => {
    const byDefault = asOf(ROWS)
    expect(selectionInForce(ROWS, byDefault, null)).toBe(byDefault) // the very set that was handed over
  })

  it('a choice made on these rows stands, and the next tick is made on top of it', () => {
    const first = choiceAfterToggle(ROWS, asOf(ROWS), 2) // the second way to change site A replaces the first
    expect(selectionInForce(ROWS, asOf(ROWS), first)).toBe(first.picked)
    expect(first.picked.has(rowKeyOf(ROWS[2], 2))).toBe(true)
    expect(first.picked.has(rowKeyOf(ROWS[0], 0))).toBe(false)
    const second = choiceAfterToggle(ROWS, selectionInForce(ROWS, asOf(ROWS), first), 3) // site B unticked
    expect(second.rows).toBe(ROWS)
    expect(sorted(second.picked)).toEqual(sorted(new Set([rowKeyOf(ROWS[1], 1), rowKeyOf(ROWS[2], 2)])))
  })

  it('another list of rows starts from its default, also when every key of the old ticks fits a row of it', () => {
    const made = choiceAfterToggle(ROWS, asOf(ROWS), 2) // site A by the dearer way, on ROWS
    const sameKeys = ROWS.map((r) => ({ ...r })) // another list (a new array) in which every row key is the same
    expect(sorted(made.picked).every((key) => sameKeys.some((r, i) => rowKeyOf(r, i) === key))).toBe(true) // the old ticks fit
    expect(sorted(selectionInForce(sameKeys, asOf(sameKeys), made))).toEqual(sorted(asOf(sameKeys)))
    expect(selectionInForce(sameKeys, asOf(sameKeys), made).has(rowKeyOf(sameKeys[2], 2))).toBe(false) // the dearer way is not ticked there
  })

  it('a list of fewer rows has no tick of a row that is gone', () => {
    const made = choiceAfterToggle(ROWS, asOf(ROWS), 3)
    const fewer = ROWS.slice(0, 2)
    expect(sorted(selectionInForce(fewer, asOf(fewer), made))).toEqual(sorted(asOf(fewer)))
  })

  it('a tick made while the choice belongs to older rows is made on top of the default of the current ones', () => {
    const old = choiceAfterToggle(ROWS, asOf(ROWS), 2)
    const current = ROWS.slice(1) // the list changed; the user's first tick on it
    const next = choiceAfterToggle(current, selectionInForce(current, asOf(current), old), 0)
    expect(next.rows).toBe(current)
    expect(sorted(next.picked)).toEqual(sorted(toggleSelection(current, asOf(current), 0)))
  })
})
