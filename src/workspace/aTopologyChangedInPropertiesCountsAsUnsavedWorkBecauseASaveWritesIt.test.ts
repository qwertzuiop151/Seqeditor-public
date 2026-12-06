// A topology changed in Properties counts as unsaved work, because a save writes it (whole-app review level C, finding c4-03).
//
// The snapshot of a sequence window held the bases, the annotations, the name and the description, but not circular or linear. OVE's
// "Linear" in Properties > General changes only `circular` when no annotation crosses the origin, so the window had no dot and closing or
// quitting did not ask, although a save at that moment writes `linear` into the LOCUS line (preserveSourceText.headWithTopology) and a
// .sbd save writes the topology too.
//
// Real code: parseSequenceFile (open; every file opens as a ring), genbankTextOf (what a save writes), sequenceSnapshot (the Workspace's
// snapshot of a sequence window) and dirtyAgainst (the comparison of useDirtyDocs).
import { describe, expect, it } from 'vitest'
import { parseSequenceFile } from '../io/parseSequenceFile'
import { genbankTextOf, type ExportableSequence } from '../io/exportSequence'
import { sequenceSnapshot } from './describeChanges'
import { dirtyAgainst } from './useDirtyDocs'

const BASES = 'acgtgcatcg'.repeat(12)
const SOURCE = [
  'LOCUS       pSYN4                    120 bp    DNA     circular SYN 01-JAN-2026',
  'FEATURES             Location/Qualifiers',
  '     misc_feature    11..40',
  '                     /label="partA"',
  'ORIGIN',
  `        1 ${BASES.slice(0, 60).match(/.{10}/g)!.join(' ')}`,
  `       61 ${BASES.slice(60).match(/.{10}/g)!.join(' ')}`,
  '//',
  '',
].join('\n')

type Doc = ExportableSequence & { circular?: boolean }
const isDirty = (saved: unknown, now: unknown) => dirtyAgainst({ sig: JSON.stringify(sequenceSnapshot(saved)) }, JSON.stringify(sequenceSnapshot(now)))
const locusTopology = (text: string) => text.split(/\r?\n/)[0].trim().split(/\s+/)[5]

describe('a topology change is unsaved work', () => {
  it('control: the file opens as a ring, an unchanged save writes it as it is, and the unchanged window is clean', async () => {
    const sd = (await parseSequenceFile(new File([SOURCE], 'pSYN4.gb'))) as Doc
    expect(sd.circular).toBe(true)
    expect(genbankTextOf(sd)).toBe(SOURCE)
    expect(isDirty(sd, { ...sd })).toBe(false)
  })

  it('set to linear: a save would write "linear", so the window counts as unsaved', async () => {
    const sd = (await parseSequenceFile(new File([SOURCE], 'pSYN4.gb'))) as Doc
    const linear = { ...sd, circular: false }
    expect(locusTopology(genbankTextOf(linear))).toBe('linear')
    expect(isDirty(sd, linear)).toBe(true)
  })

  it('set to linear and back to circular: nothing a save would write differs, the window is clean again', async () => {
    const sd = (await parseSequenceFile(new File([SOURCE], 'pSYN4.gb'))) as Doc
    expect(isDirty(sd, { ...sd, circular: true })).toBe(false)
  })
})
