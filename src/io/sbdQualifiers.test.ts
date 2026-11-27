// The qualifier grammar a `.sbd` feature record carries, in both directions.
//
// The corpus-wide proof is `dev/sbd-re/qualifier-roundtrip-census.mjs` (18 914 records re-emitted
// byte-identically). These are the rules that census cannot state on its own: what happens to an
// annotation of OURS on the way in, and what happens to a value that would break the grammar.
import { describe, it, expect } from 'vitest'
import {
  parseQualifierTail,
  formatQualifierTail,
  sanitiseQualifierValue,
  qualifiersForAnnotation,
} from './sbdQualifiers'

describe('the tail grammar', () => {
  it('round-trips SeqBuilder\'s own text', () => {
    const tail = '/label=AmpR promoter\r/gene="bla"\r/codon_start=1\r/note="confers resistance"\r'
    expect(formatQualifierTail(parseQualifierTail(tail))).toBe(tail)
  })

  it('quotes by KEY, not by value — measured over 18 914 records, no key is mixed', () => {
    // Free text is bare when the key is `label`, and a bare number is quoted when the key is `note`.
    expect(formatQualifierTail([{ key: 'label', value: 'AmpR promoter' }])).toBe('/label=AmpR promoter\r')
    expect(formatQualifierTail([{ key: 'note', value: '1' }])).toBe('/note="1"\r')
    expect(formatQualifierTail([{ key: 'transl_table', value: '11' }])).toBe('/transl_table=11\r')
    expect(formatQualifierTail([{ key: 'anticodon', value: '(pos:1..3,aa:Leu)' }])).toBe('/anticodon=(pos:1..3,aa:Leu)\r')
  })

  it('an unknown key is quoted, which is GenBank\'s own rule for free text', () => {
    expect(formatQualifierTail([{ key: 'made_up_key', value: 'x' }])).toBe('/made_up_key="x"\r')
  })

  it('drops anything that is not /key=value rather than inventing a key for it', () => {
    expect(parseQualifierTail('garbage\r/note="real"\r')).toEqual([{ key: 'note', value: 'real' }])
  })
})

describe('sanitiseQualifierValue', () => {
  it('turns a line break into a space — a CR would end the entry and make the rest a phantom qualifier', () => {
    expect(sanitiseQualifierValue('two\r\nlines')).toBe('two lines')
    expect(formatQualifierTail([{ key: 'note', value: 'a\rb' }])).toBe('/note="a b"\r')
  })

  // REVISED 2026-11-22: a character outside latin-1 used to be DROPPED ("α-helix"
  // became "-helix"). The value is now stored whole as UTF-8, one byte per character of this string.
  it('keeps latin-1 (real annotations carry accents) and stores anything else as UTF-8', () => {
    expect(sanitiseQualifierValue('Müller')).toBe('Müller')
    expect(sanitiseQualifierValue('α-helix')).toBe('Î±-helix')
    expect(new TextDecoder().decode(Uint8Array.from(sanitiseQualifierValue('Müller α'), (c) => c.charCodeAt(0)))).toBe('Müller α')
  })
})

describe('qualifiersForAnnotation', () => {
  it('writes the name as /label, and the annotation\'s own notes after it', () => {
    expect(qualifiersForAnnotation({ name: 'AmpR', notes: { note: ['confers resistance'], gene: ['bla'] } })).toEqual([
      { key: 'label', value: 'AmpR' },
      { key: 'note', value: 'confers resistance' },
      { key: 'gene', value: 'bla' },
    ])
  })

  it('does not write a second /label when the notes already state one', () => {
    const out = qualifiersForAnnotation({ name: 'AmpR', notes: { label: ['AmpR promoter'] } })
    expect(out.filter((q) => q.key === 'label')).toHaveLength(1)
    expect(out[0].value).toBe('AmpR promoter')
  })

  it('writes a repeated qualifier once per value', () => {
    expect(qualifiersForAnnotation({ name: 'x', notes: { note: ['one', 'two'] } })).toEqual([
      { key: 'label', value: 'x' },
      { key: 'note', value: 'one' },
      { key: 'note', value: 'two' },
    ])
  })

  it('leaves SeqBuilder\'s own bookkeeping out — it describes the file, not the annotation', () => {
    const out = qualifiersForAnnotation({ name: 'x', notes: { current: ['1'], dnas_title: ['x'], note: ['keep'] } })
    expect(out.map((q) => q.key)).toEqual(['label', 'note'])
  })

  it('ignores a key that could not be written as a qualifier at all', () => {
    const out = qualifiersForAnnotation({ name: 'x', notes: { 'not a key': ['v'] } })
    expect(out.map((q) => q.key)).toEqual(['label'])
  })
})
