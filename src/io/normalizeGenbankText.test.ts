// The caret-dialect repair (GenBank fidelity, S1). The corpus proof lives in the round-trip harness;
// these pin the behaviour that must not drift — above all that a NORMAL file is returned untouched,
// since this runs on every GenBank file that is opened.
import { describe, expect, it } from 'vitest'
import { formatOriginBlock, joinWrappedQualifiers, normalizeGenbankText } from './normalizeGenbankText'

const HEAD = [
  'LOCUS       TEST                      12 bp    DNA     circular SYN 31-JUL-2026',
  'DEFINITION  a test.',
  'FEATURES             Location/Qualifiers',
  '     source          1..12',
  '                     /dnas_title="TEST"',
].join('\n')

describe('normalizeGenbankText', () => {
  it('leaves a standard file completely alone', () => {
    const standard = `${HEAD}\nORIGIN\n        1 atgcatgcatgc\n//\n`
    const r = normalizeGenbankText(standard)
    expect(r.text).toBe(standard)
    expect(r.repairs).toEqual([])
  })

  it('leaves a file alone when it merely CONTAINS carets somewhere', () => {
    // A caret is legal inside a location (55^56) and inside note text; only a line that is nothing
    // but carets is the marker.
    const withCaret = `${HEAD}\n     misc_feature    5^6\n                     /note="cuts here ^^ see ref"\nORIGIN\n        1 atgcatgcatgc\n//\n`
    expect(normalizeGenbankText(withCaret).repairs).toEqual([])
  })

  it('recovers bases written after "^^" with no ORIGIN line (the 5 unopenable files)', () => {
    const r = normalizeGenbankText(`${HEAD}\n^^\natgcatgcatgc\n//\n`)
    expect(r.repairs).toHaveLength(1)
    expect(r.text).toContain('ORIGIN')
    expect(r.text).toContain('        1 atgcatgcat gc')
    expect(r.text.trimEnd().endsWith('//')).toBe(true)
  })

  it('recovers bases when ORIGIN is present but empty (the 2 silent "0 bp" files)', () => {
    const r = normalizeGenbankText(`${HEAD}\nORIGIN      \n^^\natgcatgcatgc\n//\n`)
    expect(r.repairs).toHaveLength(1)
    // exactly ONE ORIGIN — the empty one must not survive next to the repaired one
    expect(r.text.split('\n').filter((l) => l.startsWith('ORIGIN'))).toHaveLength(1)
    expect(r.text).toContain('        1 atgcatgcat gc')
  })

  it('joins bases across however many lines, ignoring numbers and spacing', () => {
    const r = normalizeGenbankText(`${HEAD}\n^^\natgcat\ngcatgc\n//\n`)
    expect(r.text).toContain('        1 atgcatgcat gc')
    expect(r.repairs[0]).toContain('12 bases')
  })

  it('handles a multi-record file where only one record is affected', () => {
    const clean = `${HEAD}\nORIGIN\n        1 ttttttttttt\n//`
    const broken = `${HEAD}\n^^\natgcatgcatgc\n//`
    const r = normalizeGenbankText(`${clean}\n${broken}\n`)
    expect(r.repairs).toHaveLength(1)
    // the untouched record keeps its own formatting verbatim — we only rewrite the caret record
    expect(r.text).toContain('        1 ttttttttttt')
    expect(r.text).toContain('        1 atgcatgcat gc')
    expect(r.text.split('\n').filter((l) => l.trim() === '//')).toHaveLength(2)
  })

  it('formats long sequences the way GenBank does', () => {
    const seq = 'acgt'.repeat(20) // 80 bases
    const block = formatOriginBlock(seq).split('\n')
    expect(block).toHaveLength(2)
    expect(block[0]).toBe('        1 acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt')
    expect(block[1]).toBe('       61 acgtacgtac gtacgtacgt')
  })
})

describe('line endings', () => {
  it('handles a file whose lines end with a LONE CR (old Mac, as DNASTAR writes)', () => {
    // Measured: pDC003_1.seq has 136 lone CRs and one CRLF. A `\r?\n` split leaves the marker buried
    // inside one huge line and the repair does nothing at all — silently.
    const cr = `${HEAD}\rORIGIN      \r^^\r\natgcatgcatgc\r\n//\r\n`.replace(/\n(?!$)/g, '\r')
    const r = normalizeGenbankText(cr)
    // Two repairs now, not one: the qualifier rejoin (S4) runs on every file, the caret repair on this one.
    expect(r.repairs.some((x) => x.includes('^^'))).toBe(true)
    expect(r.text).toContain('        1 atgcatgcat gc')
  })
})

describe('joinWrappedQualifiers (S4)', () => {
  it('rejoins a wrapped value WITH the space GenBank dropped at the wrap', () => {
    // The exact shape that produced "usinggene" in CP028685.1.seq.
    const lines = [
      '     CDS             1..30',
      '                     /note="Derived by automated computational analysis using',
      '                     gene prediction method: Protein Homology."',
    ]
    expect(joinWrappedQualifiers(lines)[1]).toBe(
      '                     /note="Derived by automated computational analysis using gene prediction method: Protein Homology."',
    )
  })

  it('joins /translation WITHOUT a space — a protein is wrapped mid-word on purpose', () => {
    const lines = [
      '     CDS             1..30',
      '                     /translation="MKAEFVRILPHMFNLFLAVSPEIFIINATSILLIHGVVFSTSKK',
      '                     YDYPPLASNVGWLGLLSVLITLLLLAAGAPLL"',
    ]
    expect(joinWrappedQualifiers(lines)[1]).toContain('SKKYDYPPLASN')
    expect(joinWrappedQualifiers(lines)[1]).not.toContain('SKK YDY')
  })

  it('does not glue a new qualifier onto the previous one', () => {
    const lines = [
      '     CDS             1..30',
      '                     /gene="abc"',
      '                     /product="def"',
    ]
    expect(joinWrappedQualifiers(lines)).toHaveLength(3)
  })

  it('leaves the feature keys and the sequence alone', () => {
    const lines = ['     CDS             1..30', '     gene            1..30', 'ORIGIN', '        1 atgc']
    expect(joinWrappedQualifiers(lines)).toEqual(lines)
  })
})
