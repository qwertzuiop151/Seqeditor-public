// The catalogue is generated FROM the kit CSV, so it is a derived copy — and a derived copy that
// nobody re-checks is exactly the kind that quietly overrules its source. This re-parses the CSV on
// every run and fails on any divergence: a number changed on the sheet, a row added, a name
// respelled. Updating the kit therefore means editing the CSV and letting this test name the diff.

import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  LAB_STOCK_CATALOG_NAMES,
  labStockNumber,
  labStockSpelling,
  labStockTubeNames,
  isLabStock,
} from './labStockCatalog'

const CSV = path.resolve(__dirname, '..', 'fixtures', 'enzymes', 'FastDigest_ThermoFisher_lab-stock.csv')

/** The sheet as {name → number} over BOTH spellings of a two-name row. */
function sheet(): Map<string, number> {
  const raw = fs.readFileSync(CSV, 'utf8')
  const out = new Map<string, number>()
  for (const line of raw.split(/\r?\n/)) {
    const cells = line.split(';')
    const first = (cells[0] ?? '').replace(/^﻿/, '').trim()
    const nr = Number((cells[1] ?? '').trim())
    if (!first || first === 'Name' || /^(FastDigest|Nr\.|upper shelf)/.test(first)) continue
    if (!Number.isFinite(nr) || nr === 0) continue
    const m = first.match(/^(.+?)\s*\((.+?)\)$/)
    for (const n of (m ? [m[1], m[2]] : [first])) out.set(n.replace(/\s+/g, ''), nr)
  }
  return out
}

describe('the lab stock catalogue', () => {
  it('carries exactly the sheet, name for name and number for number', () => {
    const s = sheet()
    expect([...LAB_STOCK_CATALOG_NAMES].sort()).toEqual([...s.keys()].sort())
    for (const [name, nr] of s) expect(labStockNumber(name), name).toBe(nr)
  })

  it('is the shape the sheet actually has', () => {
    const s = sheet()
    // 146 names on 103 tubes — update deliberately, not by accident.
    expect(s.size).toBe(146)
    expect(new Set(s.values()).size).toBe(103)
  })

  it('answers the number asked for in issue #70', () => {
    expect(labStockNumber('DraI')).toBe(593)
  })

  it('looks names up regardless of case or stray spacing', () => {
    expect(labStockNumber('  bsai ')).toBe(584)
    expect(labStockSpelling('ECORI')).toBe('EcoRI')
  })

  it('treats the two names on one tube as one thing (issue #69)', () => {
    // Same number = same tube = the user's own isoschizomer relation.
    expect(labStockNumber('AccI')).toBe(labStockNumber('XmiI'))
    expect([...labStockTubeNames('XmiI')].sort()).toEqual(['AccI', 'XmiI'])
    expect([...labStockTubeNames('AdeI')].sort()).toEqual(['AdeI', 'DraIII'])
  })

  it('gives a single-name tube just itself', () => {
    expect(labStockTubeNames('EcoRI')).toEqual(['EcoRI'])
  })

  it('says nothing about an enzyme the lab does not stock', () => {
    // MspI and HpaII cut the same site, but only one of these is on the shelf here.
    expect(isLabStock('UbaN13I')).toBe(false)
    expect(labStockNumber('UbaN13I')).toBeUndefined()
    expect(labStockTubeNames('UbaN13I')).toEqual([])
  })

  it('does not confuse two enzymes that share a site but not a tube', () => {
    // MspI (592) and HpaII (570) are isoschizomers with different methylation sensitivity — two
    // tubes, two numbers. Collapsing them would be a claim about the biology, not about the shelf.
    expect(labStockNumber('MspI')).toBe(592)
    expect(labStockNumber('HpaII')).toBe(570)
    expect(labStockTubeNames('MspI')).toEqual(['MspI'])
  })
})
