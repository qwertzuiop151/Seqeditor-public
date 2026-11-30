// UI prototype G1 (28.11.2026): the gold data-link button; blue when adding the data is the next step (#61 wins).
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import DataLinkButton from './DataLinkButton'

describe('DataLinkButton', () => {
  it('gold with the folder-plus icon and "Add …"', () => {
    expect(renderToStaticMarkup(<DataLinkButton what="reads" onClick={() => {}} />)).toMatch(/<button[^>]*class="bp3-button bp3-icon-folder-new app-data-link"[^>]*>Add reads…<\/button>/)
  })
  it('the link exists: normal button look, the gold stays only on the icon (over the gold fill)', () => {
    const html = renderToStaticMarkup(<DataLinkButton what="file" linked onClick={() => {}} />)
    expect(html).toContain('class="bp3-button bp3-icon-folder-new app-data-link--linked"')
    expect(html).not.toMatch(/app-data-link[ "]/)
  })
  it('blue instead of gold when it is the next step, same icon and label', () => {
    const html = renderToStaticMarkup(<DataLinkButton what="reads" next onClick={() => {}} />)
    expect(html).toContain('bp3-intent-primary')
    expect(html).not.toContain('app-data-link')
    expect(html).toContain('bp3-icon-folder-new')
    expect(html).toContain('>Add reads…<')
  })
})
