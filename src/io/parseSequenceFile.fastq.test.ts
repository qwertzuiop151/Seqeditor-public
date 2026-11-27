// What `parseSequenceFile` gives for a FASTQ file (11.11.2026). The USER's open does not come through
// here: a FASTQ opens as the reads window (pinned below, on the Workspace source). This is the answer
// for the readers that want one sequence of a file without a window (library index, folder search):
// the first record with bases, as a plain linear sequence.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseSequenceFile } from './parseSequenceFile'

type Parsed = { sequence?: string; circular?: boolean; chromatogramData?: unknown }
const parse = (text: string, name: string) => parseSequenceFile(new File([text], name)) as Promise<Parsed>

describe('parseSequenceFile, FASTQ', () => {
  it('gives the bases of a single record, linear, an N kept', async () => {
    const sd = await parse('@contig_1 length=12\nACGTNACGTACG\n+\nIIIII5IIIII!\n', 'pDC132_I_contig.fastq')
    expect(sd.sequence?.toUpperCase()).toBe('ACGTNACGTACG')
    expect(sd.circular).toBe(false)
  })

  it('reads a .fq the same way, with a "+" line that repeats the name', async () => {
    const sd = await parse('@r1\nACGTACGT\n+r1\nIIIIIIII\n', 'read.fq')
    expect(sd.sequence?.toUpperCase()).toBe('ACGTACGT')
  })

  it('gives the first record that has bases', async () => {
    expect((await parse('@a\nAAAACCCC\n+\nIIIIIIII\n@b\nGGGGTTTT\n+\nIIIIIIII\n', 'run_R1_001.fastq')).sequence?.toUpperCase()).toBe('AAAACCCC')
    expect((await parse('@empty\n\n+\n\n@b\nGGGGTTTT\n+\nIIIIIIII\n', 'two.fastq')).sequence?.toUpperCase()).toBe('GGGGTTTT')
  })

  // INVERTED on the evening it was written. The first version attached
  // `chromatogramData`, so a sequence window drew the quality on the editor's chromatogram track;
  // that look was rejected. A sequence made from a read carries bases only.
  it('carries NO chromatogram data: the editor\'s quality track is not how a read\'s quality is shown', async () => {
    const sd = await parse('@r1\nACGTACGT\n+\nIIIIIIII\n', 'read.fastq')
    expect(sd.chromatogramData).toBeUndefined()
  })

  it('refuses a file that is not FASTQ in the reader\'s words, and an empty one', async () => {
    await expect(parse('>r1\nACGT\n', 'fasta-inside.fastq')).rejects.toThrow('Not a valid FASTQ file: record 1 (line 1) does not begin with "@".')
    await expect(parse('', 'empty.fastq')).rejects.toThrow('The file contains no FASTQ record.')
    await expect(parse('@r\n\n+\n\n', 'nobases.fastq')).rejects.toThrow('The file contains no sequence.')
  })
})

describe('a FASTQ file the user opens becomes the reads window, not a sequence window', () => {
  // Source guards: Workspace.tsx cannot be imported here (it drags in the editor's stylesheet).
  const ws = readFileSync(new URL('../workspace/Workspace.tsx', import.meta.url), 'utf8')
  const openFileSrc = readFileSync(new URL('./openFile.ts', import.meta.url), 'utf8')

  it('openFileAtRange routes it before the sequence-window path', () => {
    const body = ws.slice(ws.indexOf('const openFileAtRange'))
    const route = body.indexOf('isFastqFileName(file.name)')
    const sequenceWindow = body.indexOf('openInNewWindow(file, opts)')
    expect(route, 'the FASTQ route is gone from openFileAtRange').toBeGreaterThan(0)
    expect(sequenceWindow).toBeGreaterThan(route)
    expect(ws).toMatch(/openToolWindow\(FASTQ_READS_KIND, payload, file\.name\)/)
  })

  it('and no notice about "read 1" is left in the sequence-window open (the first version had one)', () => {
    expect(openFileSrc).not.toMatch(/fastq/i)
    expect(ws).not.toMatch(/is shown\./)
  })
})
