// A GenBank file with a BASE COUNT line between its feature table and ORIGIN stays readable after a base edit (whole-app review level C,
// finding c1-02).
//
// After any base edit the file is rebuilt by the writer, which puts every header line the parser did not model (`extraLines`) above
// FEATURES: BASE COUNT ended up in the head with the counts of the old bases, and Biopython refused the saved file ("Sequence line
// mal-formed"). The GenBank format places BASE COUNT (and CONTIG) after the feature table, right before ORIGIN, and BASE COUNT states the
// number of each base of the record.
//
// Real chain: parseSequenceFile (open), the base edit as OVE's editor makes it (sequence-utils), genbankTextOf (what a save writes).
import { describe, expect, it } from 'vitest'
import { insertSequenceDataAtPositionOrRange } from '@teselagen/sequence-utils'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf, type ExportableSequence } from './exportSequence'

const BASES = 'aacgtgcatt'.repeat(12) // 120 synthetic bases: 36 a, 24 c, 24 g, 36 t
const origin = (seq: string) => {
  const out: string[] = []
  for (let i = 0; i < seq.length; i += 60) out.push(`${String(i + 1).padStart(9)} ${seq.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`)
  return out
}
const SOURCE = [
  'LOCUS       pSYN2                    120 bp    DNA     circular SYN 01-JAN-2026',
  'DEFINITION  Synthetic record with a BASE COUNT line.',
  'ACCESSION   .',
  'KEYWORDS    .',
  'FEATURES             Location/Qualifiers',
  '     misc_feature    11..40',
  '                     /label="partA"',
  '     misc_feature    complement(61..90)',
  '                     /label="partB"',
  'BASE COUNT       36 a     24 c     24 g     36 t',
  'ORIGIN',
  ...origin(BASES),
  '//',
  '',
].join('\n')

type Doc = ExportableSequence & { sequence: string }
const open = async (text: string) => (await parseSequenceFile(new File([text], 'pSYN2.gb'))) as Doc
const at = (lines: string[], re: RegExp) => lines.findIndex((l) => re.test(l))

/** Counts of a, c, g and t in a sequence, as BASE COUNT states them. */
const counts = (seq: string) => ['a', 'c', 'g', 't'].map((b) => [...seq.toLowerCase()].filter((x) => x === b).length)

describe('BASE COUNT after a base edit', () => {
  it('control: the unchanged file saves byte for byte, BASE COUNT where it was', async () => {
    expect(genbankTextOf(await open(SOURCE))).toBe(SOURCE)
  })

  it('a BASE COUNT line, if the rebuilt file has one, stands behind the last feature, in front of ORIGIN, with the counts of the saved bases', async () => {
    const sd = await open(SOURCE)
    const edited = { ...sd, ...insertSequenceDataAtPositionOrRange({ sequence: 'gggg' }, sd, 0) } as Doc
    const lines = genbankTextOf(edited).split(/\r?\n/)
    const features = at(lines, /^FEATURES\b/)
    const originAt = at(lines, /^ORIGIN\b/)
    const baseCount = at(lines, /^BASE COUNT\b/)
    expect(features).toBeGreaterThan(0)
    expect(originAt).toBeGreaterThan(features)
    // nothing but feature lines (5 spaces or 21 spaces indent) between FEATURES and the first top-level line after it
    const firstTopLevelAfterTable = lines.findIndex((l, i) => i > features && /^\S/.test(l))
    expect([originAt, baseCount]).toContain(firstTopLevelAfterTable)
    if (baseCount >= 0) {
      expect(baseCount).toBeGreaterThan(features)
      expect(baseCount).toBeLessThan(originAt)
      const stated = [...lines[baseCount].matchAll(/(\d+)\s+([acgt])\b/g)].map((m) => Number(m[1]))
      expect(stated).toEqual(counts('gggg' + BASES))
    }
    // the head (LOCUS to FEATURES) holds no BASE COUNT
    expect(lines.slice(0, features).some((l) => /^BASE COUNT\b/.test(l))).toBe(false)
  })
})
