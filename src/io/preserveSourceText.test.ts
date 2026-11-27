// Saving keeps the source file byte-for-byte wherever the user changed nothing.
//
// The property under test is not "the output parses" but "the output IS the input" — that is the
// acceptance criterion for the SnapGene round trip, and no re-serialising writer can satisfy it.
import { describe, expect, it } from 'vitest'
import { genbankToJson } from '@teselagen/bio-parsers'
import { fingerprintsOf, saveKeepingSource, splitGenbank, collectSourceBlocks } from './preserveSourceText'

const CRLF = String.fromCharCode(13) + String.fromCharCode(10)

/** A small file written the way SnapGene writes one: unquoted /label, a wrapped note, CRLF. */
const SOURCE = [
  'LOCUS       ROUNDTRIP                640 bp    DNA     circular SYN 16-APR-2026',
  'DEFINITION  .',
  'ACCESSION   .',
  'FEATURES             Location/Qualifiers',
  '     misc_feature    11..100',
  '                     /label=alpha',
  '                     /note="a note that is long enough to be wrapped across two whole ',
  '                     lines by any writer"',
  '     CDS             complement(201..300)',
  '                     /codon_start=1',
  '                     /label=beta',
  'ORIGIN',
  ...Array.from({ length: 10 }, (_, i) => `${String(i * 64 + 1).padStart(9)} atgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgc`),
  '//',
  '',
].join(CRLF)

async function open(text: string) {
  const parsed = (await genbankToJson(text)) as { parsedSequence: Record<string, unknown> }[]
  const sd = parsed[0].parsedSequence
  return { sd, fingerprints: fingerprintsOf(sd) }
}

function save(text: string, sd: Record<string, unknown>, fingerprints: ReturnType<typeof fingerprintsOf>, reserialise = () => 'REBUILT') {
  return saveKeepingSource({ source: text, current: sd, sourceFingerprints: fingerprints, reserialise })
}

describe('saving keeps the source', () => {
  it('returns the file unchanged, byte for byte, when nothing was edited', async () => {
    const { sd, fingerprints } = await open(SOURCE)
    const r = save(SOURCE, sd, fingerprints)
    expect(r.fellBack).toBeNull()
    expect(r.text).toBe(SOURCE)
  })

  it('keeps the CRLF line endings and the unquoted qualifiers a rebuild would rewrite', async () => {
    const { sd, fingerprints } = await open(SOURCE)
    const out = save(SOURCE, sd, fingerprints).text
    expect(out).toContain('/label=alpha')
    expect(out).not.toContain('/label="alpha"')
    expect(out).toContain('/codon_start=1')
    expect(out).toContain(CRLF)
    // The LOCUS date is the file's own, not today's.
    expect(out).toContain('16-APR-2026')
  })

  it('rewrites ONLY the edited feature and leaves its neighbour untouched', async () => {
    const { sd, fingerprints } = await open(SOURCE)
    const feats = sd.features as Record<string, { name?: string; type?: string; start: number; end: number }>
    const alpha = Object.values(feats).find((f) => f.name === 'alpha')!
    alpha.name = 'alpha-renamed'
    // The rebuild supplies the block for the changed feature; give it a recognisable one.
    const rebuilt = [
      'LOCUS       X                        1 bp    DNA     linear   SYN 04-AUG-2026',
      'FEATURES             Location/Qualifiers',
      '     misc_feature    11..100',
      '                     /label="alpha-renamed"',
      'ORIGIN',
      '//',
      '',
    ].join('\n')
    const r = save(SOURCE, sd, fingerprints, () => rebuilt)
    expect(r.fellBack).toBeNull()
    expect(r.rewrittenBlocks).toBe(1)
    expect(r.verbatimBlocks).toBe(1)
    expect(r.text).toContain('/label="alpha-renamed"')
    // The untouched CDS still carries the source's own spelling.
    expect(r.text).toContain('/codon_start=1')
    expect(r.text).toContain('/label=beta')
  })

  it('drops the block of a feature that was deleted, and keeps the rest verbatim', async () => {
    const { sd, fingerprints } = await open(SOURCE)
    const feats = sd.features as Record<string, unknown>
    for (const [id, f] of Object.entries(feats)) if ((f as { name?: string }).name === 'alpha') delete feats[id]
    const r = save(SOURCE, sd, fingerprints)
    expect(r.fellBack).toBeNull()
    expect(r.text).not.toContain('/label=alpha')
    expect(r.text).toContain('/label=beta')
    expect(r.text).toContain('16-APR-2026')
  })

  it('falls back to the rebuild when the SEQUENCE changed — every coordinate moved', async () => {
    const { sd, fingerprints } = await open(SOURCE)
    sd.sequence = (sd.sequence as string).slice(0, 100)
    const r = save(SOURCE, sd, fingerprints)
    expect(r.fellBack).toBe('the sequence changed')
    expect(r.text).toBe('REBUILT')
  })

  it('splits and re-joins any file without losing a byte', () => {
    const parts = splitGenbank(SOURCE)!
    expect(parts.head + parts.body + parts.tail).toBe(SOURCE)
    const blocks = collectSourceBlocks(parts.body)
    expect(blocks.map((b) => b.text).join('')).toBe(parts.body)
  })
})
