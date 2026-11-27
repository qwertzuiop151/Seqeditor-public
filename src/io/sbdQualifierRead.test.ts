// The .sbd reader reads a record's qualifiers with the SAME grammar the writer emits them with
// (2026-09-27). Before, a regex over the whole record cut a bare value at its first "/":
// `/label=M13/pUC Forward` came back as "M13" — 544 values in 382 of 525 files. The corpus-wide
// check is `dev/sbd-re/qualifier-reader-phantom-gate.mjs` (reader == grammar on every key, exit
// code); these are the concrete cases, on synthetic records so they run anywhere.
import { describe, it, expect } from 'vitest'
import { readQualifiers } from './sbdBinary'

/** A record: a 416-byte binary head that states its own structure (one segment, head length 416,
 *  see sbdRecordLayout.ts), then the qualifier text as raw bytes. */
function record(textBytes: number[], head?: number[]): Uint8Array {
  const h = new Array(416).fill(0)
  if (head) head.forEach((b, i) => (h[i] = b))
  h[264] = 0x01
  h[265] = 0xa0
  h[353] = 1
  return Uint8Array.from([...h, ...textBytes])
}
const latin1 = (s: string) => Array.from(s, (c) => c.charCodeAt(0))
const utf8 = (s: string) => Array.from(new TextEncoder().encode(s))

describe('readQualifiers — one grammar with the writer', () => {
  it('keeps a bare value that contains a slash (the reported case)', () => {
    const q = readQualifiers(record(latin1('/label=M13/pUC Forward\r/note="In lacZ gene"\r')))
    expect(q.label).toEqual(['M13/pUC Forward'])
    expect(q.note).toEqual(['In lacZ gene'])
  })

  it('keeps a quoted value with slashes and inner text intact', () => {
    const q = readQualifiers(record(latin1('/note="cut with EcoRI/BamHI, 5\'/3\' ends"\r')))
    expect(q.note).toEqual(["cut with EcoRI/BamHI, 5'/3' ends"])
  })

  it('never reads the binary head, even where it spells a qualifier', () => {
    const q = readQualifiers(record(latin1('/label=real\r'), latin1('/note=phantom\r')))
    expect(q).toEqual({ label: ['real'] })
  })

  it('reads latin-1 letters as SeqBuilder stores them (one byte each)', () => {
    expect(readQualifiers(record(latin1('/note="Fünftel 2"\r'))).note).toEqual(['Fünftel 2'])
  })

  it('reads UTF-8 text as UTF-8, and double-encoded text back to what was meant', () => {
    expect(readQualifiers(record([...latin1('/note="'), ...utf8('± 2 µg at 37 °C'), ...latin1('"\r')])).note)
      .toEqual(['± 2 µg at 37 °C'])
    // lacZα that went through two UTF-8 encoders (pLannotate -> SnapGene -> SeqBuilder)
    const twice = utf8(String.fromCharCode(...utf8('lacZα (fragment)')))
    expect(readQualifiers(record([...latin1('/label='), ...twice, 13])).label).toEqual(['lacZα (fragment)'])
  })

  it('still leaves out internal keys, tool bookkeeping and SnapGene colour notes', () => {
    const q = readQualifiers(record(latin1('/current=1\r/dnas_title=x\r/database="snapgene"\r/note="color: #ff0000"\r/gene="bla"\r')))
    expect(q).toEqual({ gene: ['bla'] })
  })

  it('stops at the first binary byte behind the text', () => {
    const rec = record([...latin1('/label=tail end\r'), 0, 0, 7, ...latin1('/note=next record')])
    expect(readQualifiers(rec)).toEqual({ label: ['tail end'] })
  })
})
