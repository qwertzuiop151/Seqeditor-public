// UI prototype F2 (28.11.2026): a window whose enzyme set is empty says "No cut sites shown" in its tab row and offers the Enzymes
// dialog; with enzymes chosen the line is gone. The default stays EMPTY (the author's decision of 2026-07-14, specialFilters.ts).
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import WindowTabRowActions from './WindowTabRowActions'
import { DEFAULT_FILTER } from '../enzymes/specialFilters'

describe('the tab row says when no cut sites are shown (UI prototype F2)', () => {
  it('empty enzyme set: the state and the way to choose enzymes, beside Find', () => {
    const html = renderToStaticMarkup(<WindowTabRowActions findOpen={false} onFind={() => {}} noEnzymes onChooseEnzymes={() => {}} />)
    expect(html).toContain('No cut sites shown')
    expect(html).toMatch(/<button[^>]*bp3-icon-cut[^>]*>Choose enzymes…<\/button>/)
    expect(html.indexOf('Choose enzymes')).toBeLessThan(html.indexOf('>Find<'))
  })

  it('enzymes chosen: only Find', () => {
    const html = renderToStaticMarkup(<WindowTabRowActions findOpen={false} onFind={() => {}} noEnzymes={false} onChooseEnzymes={() => {}} />)
    expect(html).not.toContain('No cut sites shown')
    expect(html).not.toContain('Choose enzymes')
  })

  it('the default enzyme set is still empty: the line does not replace the decision for a clean map', () => {
    expect(DEFAULT_FILTER).toEqual([])
  })
})
