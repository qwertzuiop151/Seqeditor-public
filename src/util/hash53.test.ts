// hash53 tells two long texts apart without keeping them: the Golden Gate index holds a hash of the bases of every fragment, and two plasmids whose fragments differ in ONE base must not share it,
// wherever that base lies. Test of review layer D (finding ggt-09): the hash had no test, and a loop that stopped one character short (the last base of a fragment not counted) changed no other test.
// The known values are not computed by this code: they come from an independent implementation of the published cyrb53 algorithm (public domain) written for this test in Python with explicit
// 32-bit arithmetic (27.11.2026); the values of "a" (7929297801672961) and "b" (8684336938537663) are the published ones.
import { describe, expect, it } from 'vitest'
import { hash53 } from './hash53'

const KNOWN: [text: string, hex: string][] = [
  ['', 'bdcb81aee8d83'],
  ['a', '1c2ba782c97901'],
  ['b', '1eda5bc254d2bf'],
  ['ab', 'c04978a846752'],
  ['ba', '54e8e1a8f2469'],
  ['revenge', 'e64cc3b748385'],
  ['revenue', '1d85148d13f93a'],
  ['ACGT', '1423f17bde7e7a'],
  ['GGTCTC', '1dd02281d6cb38'],
  ['ACGTACGTAC', '67e48e40328ef'],
  ['ACGTTGCAAGGCTTACCGGATCGATCGATTAGCCGATCGGATCGATTTAGC', '19f7c0ff8d2517'],
  // the separators the fragment identity puts between the parts of an annotation and between annotations
  ['a\u0001b\u0002c', 'b37c5f8aa0e63'],
  ['top\u0001GFP\u0001CDS\u00011\u000110\u000130\u00010\u00010\u0001720', 'cfc935233ad3'],
  ['The quick brown fox jumps over the lazy dog', 'dc350ebfa20ed'],
]

describe('hash53', () => {
  it.each(KNOWN)('gives the known value of %j as hexadecimal', (text, hex) => {
    expect(hash53(text)).toBe(hex)
  })

  it('counts every character: a text that differs in one place, the first and the last included, has another hash', () => {
    const text = 'ACGTTGCAAGGCTTACCGGATCGATCGATTAGCCGATCGG'
    const seen = new Set<string>([hash53(text)])
    let changed = 0
    for (let at = 0; at < text.length; at++) {
      const other = text.slice(0, at) + (text[at] === 'A' ? 'C' : 'A') + text.slice(at + 1)
      expect(other).not.toBe(text)
      expect(hash53(other), `a change at ${at} of ${text.length}`).not.toBe(hash53(text))
      seen.add(hash53(other))
      changed++
    }
    expect(changed).toBe(text.length)
    expect(seen.size).toBe(text.length + 1) // and no two of the changed texts share a hash either
  })

  it('counts the order of the characters and a character added at either end', () => {
    expect(hash53('ab')).not.toBe(hash53('ba'))
    expect(hash53('ACGT')).not.toBe(hash53('ACGTA'))
    expect(hash53('ACGT')).not.toBe(hash53('AACGT'))
  })

  it('is at most 53 bits, written in lower-case hexadecimal, and the same for the same text', () => {
    for (const [text] of KNOWN) {
      const h = hash53(text)
      expect(h).toMatch(/^[0-9a-f]{1,14}$/)
      expect(Number.parseInt(h, 16)).toBeLessThan(2 ** 53)
      expect(hash53(text)).toBe(h)
    }
  })
})
