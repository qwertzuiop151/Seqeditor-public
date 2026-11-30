// UI prototype e (28.11.2026), the user on prototype d: "open a sequence file should be discouraged actively, it's oldschool high friction". The new user's
// start screen is folder first: one dominant blue card "Add plasmid folder…" with its benefit; "Open a single file…" is a small, quiet button below it.
// A single file opened from a folder that is not a plasmid folder offers exactly that folder in its window, once ("Dismiss" is remembered per folder).
import { beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import ChooseFolderButton from './ChooseFolderButton'
import WindowTabRowActions from './WindowTabRowActions'
import { dismissFolderOffer, folderNameOf, folderToOffer, isInsideFolders, parentFolderOf, readDismissedFolders } from './singleFileFolderOffer'
import { installLocalStorageMock } from '../enzymes/localStorageMock'

installLocalStorageMock()
beforeEach(() => localStorage.clear())

const screen = fs.readFileSync(path.join(__dirname, 'WorkspaceEmptyState.tsx'), 'utf8')

describe('the new user\u2019s start screen, folder first', () => {
  // Revised with UI prototype f (29.11.2026): the card became step 1 of the dynamic numbered steps (startScreenSteps.ts).
  it('the folder is step 1, blue, with its benefit; the single file is a small normal button below the steps, no gold', () => {
    expect(renderToStaticMarkup(<ChooseFolderButton large onChoose={() => {}} />)).toMatch(/bp3-intent-primary[^"]*"[^>]*>Add plasmid folder…</)
    expect(screen).toMatch(/step === 'folder' \? \(\s*<li key=\{step\}>\s*<div className="app-start__step">\s*<ChooseFolderButton large/)
    expect(screen.indexOf('</ol>')).toBeLessThan(screen.indexOf('Open a single file…'))
    expect(screen).toContain('Indexes every sequence file in the folder and its subfolders; any construct opens by name.')
    expect(screen).toMatch(/<button type="button" className="bp3-button bp3-small bp3-icon-document-open" onClick=\{onOpenFile\}[^>]*>\s*Open a single file…/)
    expect(screen).not.toContain('what="a sequence file"') // prototype d's blue file button is gone
    expect(screen).not.toContain('startScreenFolderOffer')
  })
})

describe('the folder of a single file is offered (singleFileFolderOffer)', () => {
  it('names the parent folder of the file', () => {
    // Windows paths with backslashes and with forward slashes are the same path
    const W = String.fromCharCode(92)
    expect(parentFolderOf(['F:', 'Lab', 'Plasmids', 'p1.sbd'].join(W))).toBe(['F:', 'Lab', 'Plasmids'].join(W))
    expect(parentFolderOf('F:/Lab/Plasmids/p1.sbd')).toBe('F:/Lab/Plasmids')
    expect(parentFolderOf(`F:${W}p1.sbd`)).toBe(`F:${W}`)
    expect(parentFolderOf('p1.sbd')).toBeNull()
    expect(folderNameOf('F:/Lab/Plasmids')).toBe('Plasmids')
  })
  it('no offer for a file inside a plasmid folder (subfolders too), for a file without a path, or after "Dismiss"', () => {
    const W = String.fromCharCode(92)
    const f = ['F:', 'Lab', 'Plasmids', 'GenBank files', 'p1.gbk'].join(W)
    expect(isInsideFolders(f, ['F:/Lab'])).toBe(true)
    expect(folderToOffer(f, [`F:${W}Lab`], [])).toBeNull()
    expect(folderToOffer(undefined, [], [])).toBeNull()
    const dir = ['F:', 'Lab', 'Plasmids', 'GenBank files'].join(W)
    expect(folderToOffer(f, ['F:/Lab/Plasmid'], [])).toEqual({ dir, name: 'GenBank files' }) // a sibling with a common prefix is not a parent
    dismissFolderOffer(dir)
    expect(readDismissedFolders()).toEqual([dir])
    expect(folderToOffer(f, [], readDismissedFolders())).toBeNull()
    expect(folderToOffer('F:/Other/x.gb', [], readDismissedFolders())).toEqual({ dir: 'F:/Other', name: 'Other' })
  })
  it('the window says it in its tab row: the folder, its count, a blue "Add as plasmid folder" and a small "Dismiss"', () => {
    const html = renderToStaticMarkup(<WindowTabRowActions findOpen={false} onFind={() => {}} folderOffer={{ name: 'Plasmids', count: 156 }} onAddFolder={() => {}} onNotNow={() => {}} />)
    expect(html).toContain('Folder <b>Plasmids</b>, 156 sequence files')
    expect(html).toMatch(/bp3-intent-primary[^"]*"[^>]*>Add as plasmid folder</)
    expect(html).toMatch(/class="bp3-button bp3-small">Dismiss</)
  })
})
