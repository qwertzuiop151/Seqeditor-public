// FASTQ reads in the alignment window go through the app's own reader (io/fastq.ts, 11.11.2026).
// Pinned here: the cases the bio-parsers route got wrong (`.fq` read as FASTA, a file refused over
// one N), that a file both routes can read still gives the SAME reads, and that the file of a
// sequencing run is refused with its count instead of stalling the window or being cut down.
import { describe, expect, it } from 'vitest'
import { anyToJson } from '@teselagen/bio-parsers'
import { MAX_READS_PER_FILE, parseReadFile, parseReadFiles, readsFromParsedRecords, tooManyReadsMessage } from './loadReads'

const Q40 = (n: number) => 'I'.repeat(n)
const SEQ = 'ACGTACGTACGTACGTACGTACGTACGTAC'
const fastq = (records: Array<[string, string, string?]>) => records.map(([name, seq, q]) => `@${name}\n${seq}\n+\n${q ?? Q40(seq.length)}\n`).join('')
const stripIds = <T extends { id: string }>(reads: T[]) => reads.map(({ id: _id, ...rest }) => rest)

describe('FASTQ reads', () => {
  it('reads a .fq as FASTQ (it was read as FASTA: header and quality letters became bases)', async () => {
    const [read] = await parseReadFile(new File([fastq([['r1 some description', SEQ]])], 'contig.fq'))
    expect(read.sequence).toBe(SEQ)
    expect(read.quality).toEqual(Array(SEQ.length).fill(40))
    expect(read.name).toBe('contig.fq')
    expect(read.traceData).toBeNull()
  })

  it('keeps a read that carries an N (the whole file used to be refused)', async () => {
    const withN = SEQ.slice(0, 10) + 'N' + SEQ.slice(11)
    const [read] = await parseReadFile(new File([fastq([['r1', withN]])], 'read.fastq'))
    expect(read.sequence).toBe(withN)
  })

  it('gives the same reads as before for a file both routes can read', async () => {
    const text = fastq([
      ['r1', SEQ],
      ['r2', SEQ.toLowerCase(), '!!!!!' + Q40(SEQ.length - 10) + '!!!!!'],
    ])
    const ours = await parseReadFile(new File([text], 'two.fastq'))
    const theirs = readsFromParsedRecords('two.fastq', await anyToJson(text, { acceptParts: true, fileName: 'two.fastq' }))
    expect(stripIds(ours)).toEqual(stripIds(theirs))
    // and the low-quality ends of the second read are trimmed, as for any read with qualities
    expect(ours[1].trimStart).toBeGreaterThan(0)
    expect(ours[1].trimEnd).toBeLessThan(SEQ.length)
  })

  it('names each read of a file with several after the file and the read', async () => {
    const reads = await parseReadFile(new File([fastq([['a', SEQ], ['b', SEQ]])], 'two.fastq'))
    expect(reads.map((r) => r.name)).toEqual(['two.fastq (a)', 'two.fastq (b)'])
  })

  it('names the file in the refusal of a file that is not FASTQ', async () => {
    const { reads, failed } = await parseReadFiles([new File(['>r1\nACGT\n'], 'really-fasta.fastq')])
    expect(reads).toEqual([])
    expect(failed).toEqual(['really-fasta.fastq: Not a valid FASTQ file: record 1 (line 1) does not begin with "@".'])
  })

  it('refuses the file of a sequencing run with its count, and takes none of it', async () => {
    const n = MAX_READS_PER_FILE + 1
    const run = fastq(Array.from({ length: n }, (_, i) => [`read${i}`, SEQ] as [string, string]))
    const { reads, failed } = await parseReadFiles([new File([run], 'run_R1_001.fastq')])
    expect(reads).toEqual([])
    expect(failed).toEqual([tooManyReadsMessage('run_R1_001.fastq', n)])
    expect(failed[0]).toBe('run_R1_001.fastq: 2,001 reads. This window shows one row per read and takes at most 2,000 reads from one file.')
  })

  it('takes a file with exactly the limit', async () => {
    const run = fastq(Array.from({ length: MAX_READS_PER_FILE }, (_, i) => [`read${i}`, SEQ] as [string, string]))
    expect(await parseReadFile(new File([run], 'batch.fastq'))).toHaveLength(MAX_READS_PER_FILE)
  })
})
