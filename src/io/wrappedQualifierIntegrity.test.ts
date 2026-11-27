// A qualifier value that WRAPS must survive the round trip intact.
//
// The bug this guards (found 2026-08-04 while building the SnapGene round-trip instrument):
// bio-parsers' `featureNoteInDataToGenbankString` decided "this chunk is the last one" with a
// different arithmetic than the one it advanced by — `standardLineLength - 22 - name.length` versus
// `standardLineLength - name.length - 24`. Two characters apart, so a value ending 1–2 characters
// past the chunk boundary got its closing quote AND a continuation line with the rest plus a second
// quote:
//     /note="confers resistance to spectinomycin and streptomyci
//                          n"
// which our own re-wrapper then faithfully carried into `streptomyci"n"`. Measured on the real
// pDC044.gbk: 2 of its 9 wrapped values were destroyed, 0 were malformed in the source. The corpus
// holds 24 717 wrapped values across 104 of 188 files, so it was not an edge case; it was shipped.
//
// The test is written on the LENGTHS, not on one sentence: every value length in the window around
// the boundary is exercised, because a single example passes just as happily on an off-by-one that
// still gets the neighbours wrong.
import { describe, expect, it } from 'vitest'
import { genbankToJson } from '@teselagen/bio-parsers'
import { genbankTextOf } from './exportSequence'

const BASES = 'atgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgc'

/** A construct with one feature carrying a /note of exactly `len` characters, made of real words so
 *  the space-wrapping path is the one under test. */
function constructWithNote(len: number) {
  const word = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore'
  let value = ''
  while (value.length < len) value += (value ? ' ' : '') + word
  value = value.slice(0, len).replace(/\s$/, 'x')
  return {
    name: 'WRAPTEST',
    circular: true,
    sequence: BASES.repeat(10),
    features: [{ id: 'f1', name: 'wrapped', type: 'misc_feature', start: 10, end: 99, strand: 1, notes: { note: [value] } }],
    value,
  }
}

/** Every `/name="value"` in the text, values joined back the way a reader joins them. */
function qualifierValues(text: string, name: string): string[] {
  const out: string[] = []
  const lines = text.split(/\r?\n/)
  let current: string | null = null
  for (const line of lines) {
    const start = new RegExp(`^\\s{15,}/${name}="(.*)$`).exec(line)
    if (start) {
      if (current !== null) out.push(current)
      current = start[1]
      continue
    }
    if (current !== null && /^\s{15,}\S/.test(line) && !/^\s{15,}\//.test(line)) {
      current += ' ' + line.trim()
      continue
    }
    if (current !== null) { out.push(current); current = null }
  }
  if (current !== null) out.push(current)
  return out.map((v) => v.replace(/"$/, ''))
}

describe('a wrapped qualifier value survives export', () => {
  // The boundary sits near 52 characters for /note; sweep well past it in both directions so an
  // off-by-one anywhere in the window fails.
  const LENGTHS = Array.from({ length: 40 }, (_, i) => 35 + i)

  it('never emits a quote inside the value', () => {
    const offenders: { len: number; text: string }[] = []
    for (const len of LENGTHS) {
      const c = constructWithNote(len)
      const text = genbankTextOf(c)
      // A quote may only appear right after `="` and at the very end of a value. Any quote with a
      // word character on BOTH sides is the corruption this test exists for.
      const bad = text.match(/\w"\w/g)
      if (bad) offenders.push({ len, text: bad.join(', ') })
    }
    expect(offenders).toEqual([])
  })

  it('reads back exactly what went in, at every length across the wrap boundary', () => {
    const wrong: { len: number; got: string; want: string }[] = []
    for (const len of LENGTHS) {
      const c = constructWithNote(len)
      const got = qualifierValues(genbankTextOf(c), 'note').find((v) => v.startsWith('lorem'))
      if (got !== c.value) wrong.push({ len, got: got ?? '(missing)', want: c.value })
    }
    expect(wrong).toEqual([])
  })

  it('a real wrapped note in a real file comes back whole', async () => {
    const source = [
      'LOCUS       WRAPREAL                 640 bp    DNA     circular SYN 04-AUG-2026',
      'FEATURES             Location/Qualifiers',
      '     CDS             11..100',
      '                     /label=aadA',
      '                     /note="confers resistance to spectinomycin and ',
      '                     streptomycin"',
      'ORIGIN',
      ...Array.from({ length: 10 }, (_, i) => `${String(i * 64 + 1).padStart(9)} ${BASES}`),
      '//',
      '',
    ].join('\n')
    const parsed = (await genbankToJson(source)) as { parsedSequence: Record<string, unknown> }[]
    const text = genbankTextOf(parsed[0].parsedSequence)
    expect(text).not.toMatch(/streptomyci"n"/)
    expect(qualifierValues(text, 'note')).toContain('confers resistance to spectinomycin and streptomycin')
  })
})
