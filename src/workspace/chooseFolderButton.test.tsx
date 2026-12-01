// UI prototype F5/D2 (28.11.2026): ONE "Choose the plasmid folder…" button, on the start screen and in place of the results of Search
// library while no folder is chosen.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import ChooseFolderButton from './ChooseFolderButton'

const src = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8')

describe('Choose the plasmid folder', () => {
  it('is a data-link button, blue because adding the folder is the next step (G1, #61), with the one wording', () => {
    expect(renderToStaticMarkup(<ChooseFolderButton onChoose={() => {}} />)).toMatch(/<button[^>]*bp3-icon-folder-new[^>]*bp3-intent-primary[^>]*>Add plasmid folder…<\/button>/)
  })
  it('all three places use the one component, none spells the button out again', () => {
    for (const f of ['WorkspaceEmptyState.tsx', '../search/LibrarySearchView.tsx', '../tools/goldengate/GoldenGateView.tsx']) {
      expect(src(f)).toContain('<ChooseFolderButton')
      expect(src(f)).not.toMatch(/>\s*(Choose the plasmid folder|Choose plasmid folder|Add plasmid folder)…\s*</)
    }
  })
  it('a window can say which folder it means in the tooltip, the wording stays the same', () => {
    const html = renderToStaticMarkup(<ChooseFolderButton onChoose={() => {}} title="The folder with the plasmids of this system" />)
    expect(html).toContain('title="The folder with the plasmids of this system"')
    expect(html).toContain('>Add plasmid folder…<')
  })
  it('a window whose folder is a set of its own says what the folder is: the Golden Gate window has "Add kit folder…", the blue and the icon stay', () => {
    const html = renderToStaticMarkup(<ChooseFolderButton what="kit folder" onChoose={() => {}} />)
    expect(html).toMatch(/<button[^>]*bp3-icon-folder-new[^>]*bp3-intent-primary[^>]*>Add kit folder…<\/button>/)
    expect(src('../tools/goldengate/GoldenGateView.tsx')).toContain('<ChooseFolderButton what="kit folder"')
    expect(src('../workspace/WorkspaceEmptyState.tsx')).not.toContain('what="kit folder"')
  })
  it('Search library without a folder: the button stands where the results go, and the query field does not take the caret', () => {
    const s = src('../search/LibrarySearchView.tsx')
    expect(s).toMatch(/folders\.length === 0 \? \(\s*<div style=\{noFolderStyle\}>\s*<ChooseFolderButton/)
    expect(s).toContain('autoFocus={folders.length > 0}')
  })
})
