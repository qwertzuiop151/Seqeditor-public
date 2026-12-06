// What Save as .sbd writes, the .sbd reader reads (review level C, finding c2-04, 06.12.2026): the writer puts every qualifier of an annotation into its record, the reader
// kept only the keys of its own list and dropped every empty value, so standard INSDC qualifiers outside that list (/plasmid, /host, /country, /artificial_location) and
// a qualifier that has no value by definition (/pseudo, written as /pseudo="") were gone after reopening the file. The expected qualifiers are the ones the document is
// given here, by hand; the keys are those of the INSDC Feature Table Definition (Appendix III, qualifiers). Keys a tool writes for its own bookkeeping stay hidden, as
// decided for the reader, and an empty value of a key that HAS a value (703 empty /note entries in 572 corpus files) is still not shown.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseSbdBinary } from './sbdBinary'
import { sbdBytesFromSeed } from './sbdSave'

const SEED = new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../../electron/sbd-seed.sbd')))
const SEQ = 'ACGTTGCAACGTTGCAACGTTGCAACGTTGCAACGTTGCAACGTTGCA' // 48 bases, synthetic

function roundTrip(features: Array<{ id: string; name: string; type: string; start: number; end: number; notes: Record<string, string[]> }>) {
  const made = sbdBytesFromSeed(SEED, { sequence: SEQ, circular: true, features, primers: [] }, 'C:/x/pQ.sbd')
  const buf = made.buffer
  const back = parseSbdBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, 'pQ.sbd')
  return Object.fromEntries(back.features.map((f) => [f.name, (f as { notes?: Record<string, string[]> }).notes ?? {}]))
}

describe('qualifiers written by Save as .sbd come back when the file is reopened', () => {
  it('standard INSDC keys that were outside the reader\'s list', () => {
    const notes = roundTrip([
      { id: 'a', name: 'source', type: 'source', start: 0, end: 47, notes: { organism: ['synthetic DNA construct'], plasmid: ['pQ'], host: ['Escherichia coli'], country: ['Germany'], lab_host: ['Escherichia coli'] } },
      { id: 'b', name: 'region', type: 'misc_feature', start: 4, end: 20, notes: { artificial_location: ['heterogeneous population sequenced'], note: ['kept'] } },
    ])
    expect(notes.source).toMatchObject({ organism: ['synthetic DNA construct'], plasmid: ['pQ'], host: ['Escherichia coli'], country: ['Germany'], lab_host: ['Escherichia coli'] })
    expect(notes.region).toMatchObject({ artificial_location: ['heterogeneous population sequenced'], note: ['kept'] })
  })

  it('a qualifier that has no value by definition (/pseudo) comes back as the empty value it was written from', () => {
    const notes = roundTrip([{ id: 'g', name: 'xyz', type: 'gene', start: 4, end: 30, notes: { gene: ['xyz'], pseudo: [''] } }])
    expect(notes.xyz).toMatchObject({ gene: ['xyz'], pseudo: [''] })
  })

  it('control: an empty /note and a tool bookkeeping key stay hidden', () => {
    const notes = roundTrip([{ id: 'n', name: 'hit', type: 'misc_feature', start: 4, end: 30, notes: { note: [''], identity: ['98.5'], gene: ['hit'] } }])
    expect(notes.hit).toEqual({ label: ['hit'], gene: ['hit'] })
  })
})
