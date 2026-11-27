// issue #60 — token-based (not 1:1) feature-name matching. A single word is a substring; multiple words
// must all appear across the feature's fields in any order.
import { describe, it, expect } from 'vitest'
import { matchFeatureField, snippetAround } from './librarySearch'

describe('matchFeatureField (issue #60 smarter search)', () => {
  it('single word: plain substring (unchanged behaviour)', () => {
    expect(matchFeatureField(['CrPrrn promoter'], 'prrn')).toBe('CrPrrn promoter')
    expect(matchFeatureField(['CrPrrn promoter'], 'xyz')).toBeUndefined()
  })

  it('multi-word: all words must appear, ORDER-INDEPENDENT', () => {
    const hay = ['cox T1 element (At)']
    expect(matchFeatureField(hay, 'At cox t1 element')).toBe('cox T1 element (At)')
    expect(matchFeatureField(hay, 't1 cox')).toBe('cox T1 element (At)')
  })

  it('multi-word: words may be spread ACROSS fields (name + qualifiers)', () => {
    const hay = ['T1 element', 'gene=cox2', 'note=from Arabidopsis (At)']
    // 'cox' is in the gene field, 'element' in the name, 'at' in the note.
    const res = matchFeatureField(hay, 'cox element at')
    expect(res).toBeDefined()
  })

  it('multi-word: no match when one word is absent', () => {
    expect(matchFeatureField(['cox T1 element'], 'cox t1 promoter')).toBeUndefined()
  })

  it('a token cannot span two fields', () => {
    // 'elementgene' would only match if the fields were joined without a separator.
    expect(matchFeatureField(['T1 element', 'gene=cox'], 'elementgene')).toBeUndefined()
  })
})

describe('snippetAround (newcomer audit 2026-10-10)', () => {
  it('shows the stretch of a long field that holds the match', () => {
    const note = 'nuclear export signal, synthetic, designed and cloned by Claudia Consuelo Rubiano Castellanos'
    const s = snippetAround(note, 'nos')
    expect(s).toContain('Castellanos')
    expect(s.startsWith('…')).toBe(true)
  })
  it('returns a short field whole', () => {
    expect(snippetAround('NOS terminator', 'nos')).toBe('NOS terminator')
  })
})
