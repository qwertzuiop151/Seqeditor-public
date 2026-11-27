// The kit list and the CSV it came from must not drift apart — and every enzyme in it must be
// findable in the app.
//
// The bug this guards was silent in exactly the way that matters: the app enumerated 267 enzymes and
// looked complete, while 86 of the lab's 143 FastDigest enzymes were unreachable. Nothing
// errored, nothing was empty; a search for AgeI simply found nothing, and the natural conclusion is
// "the enzyme isn't supported" rather than "the list is the wrong list".
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { aliasedEnzymesByName } from '@teselagen/sequence-utils'
import { getAllEnzymeDefs, getAllEnzymes } from './enzymeData'
import { LAB_STOCK_ENZYME_NAMES } from './labStockEnzymes'

const CSV = path.resolve(__dirname, '..', 'fixtures', 'enzymes', 'FastDigest_ThermoFisher_lab-stock.csv')

/** The enzyme names as the kit sheet lists them, e.g. `AccI (XmiI)` -> ['AccI', 'XmiI']. */
function kitRows(): string[][] {
  const raw = fs.readFileSync(CSV, 'utf8')
  const out: string[][] = []
  for (const line of raw.split(/\r?\n/)) {
    const first = (line.split(';')[0] ?? '').replace(/^﻿/, '').trim()
    if (!first || first === 'Name' || /^(FastDigest|Nr\.|upper shelf)/.test(first)) continue
    const m = first.match(/^(.+?)\s*\((.+?)\)$/)
    out.push((m ? [m[1], m[2]] : [first]).map((s) => s.replace(/\s+/g, '')))
  }
  return out
}

describe('the lab stock list', () => {
  it('matches the CSV it was generated from', () => {
    const rows = kitRows()
    expect(rows.length).toBe(144) // the sheet as it stands; update deliberately, not by accident

    const lib = aliasedEnzymesByName as Record<string, { name?: string }>
    const resolved = new Set<string>()
    const unresolvable: string[] = []
    for (const alts of rows) {
      const key = alts.map((a) => a.toLowerCase()).find((k) => lib[k])
      if (!key) unresolvable.push(alts.join('/'))
      else resolved.add(lib[key].name ?? key)
    }
    // Every row must exist in the library — a kit entry we cannot resolve would be an enzyme the
    // user owns and the app can never offer, which is the whole failure being fixed here.
    expect(unresolvable).toEqual([])
    expect([...resolved].sort()).toEqual([...LAB_STOCK_ENZYME_NAMES].sort())
  })

  it('makes every kit enzyme reachable in the app', () => {
    const offered = new Set(getAllEnzymes().map((e) => e.name.toLowerCase()))
    const missing = LAB_STOCK_ENZYME_NAMES.filter((n) => !offered.has(n.toLowerCase()))
    expect(missing).toEqual([])
  })

  it('gives every kit enzyme a real definition, never an invented one', () => {
    // Definitions come from the library. A name we could not back with a recognition site must be
    // DROPPED, not synthesised — a wrong site silently produces wrong cut positions everywhere.
    const defs = new Map(getAllEnzymeDefs().map((e) => [e.name.toLowerCase(), e]))
    for (const name of LAB_STOCK_ENZYME_NAMES) {
      const def = defs.get(name.toLowerCase())
      expect(def, `no definition for ${name}`).toBeTruthy()
      expect(def!.site, `no site for ${name}`).toBeTruthy()
      expect(def!.forwardRegex, `no forward regex for ${name}`).toBeTruthy()
    }
  })

  it('adds to the 267 defaults rather than replacing them', () => {
    const offered = getAllEnzymes().map((e) => e.name.toLowerCase())
    expect(offered.length).toBeGreaterThan(267)
    // A few of the originals, to catch a refactor that swaps one list for the other.
    for (const n of ['ecori', 'bamhi', 'hindiii', 'bsai']) expect(offered).toContain(n)
    // and the ones that were missing before
    for (const n of ['agei', 'acc65i', 'bcli', 'acii', 'esp3i', 'rsai', 'hpaii', 'nsii']) {
      expect(offered, `${n} should now be offered`).toContain(n)
    }
  })

  it('does not duplicate an enzyme that was already in the defaults', () => {
    const offered = getAllEnzymes().map((e) => e.name.toLowerCase())
    expect(new Set(offered).size).toBe(offered.length)
  })
})
