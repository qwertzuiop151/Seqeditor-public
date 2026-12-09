// Prototype review (28.11.2026): "Add file" looked more prominent than finding a construct by typing its name, which is far more useful.
// With a folder chosen the name field is the next step: larger, focus ring, caret on load (quietly, the list stays
// closed), placeholder with a generic example (a lab's own construct names mean nothing to anyone else); "Add file…" and "New sequence"
// are small normal buttons.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const qo = fs.readFileSync(path.join(__dirname, 'QuickOpen.tsx'), 'utf8')
const start = fs.readFileSync(path.join(__dirname, 'WorkspaceEmptyState.tsx'), 'utf8')
const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8')

describe('start screen, search first', () => {
  it('the big field with a folder: larger, ringed, its own wording', () => {
    expect(qo).toContain("'Construct name, e.g. pUC19'")
    expect(qo).not.toMatch(/e\.g\. pDC\d/)
    expect(qo).toContain('app-quickopen__heroinput--search-first')
    expect(css).toMatch(/\.app-quickopen__heroinput--search-first \{[^}]*font-size: 1\.35rem;/)
    expect(css).toMatch(/\.app-quickopen__heroinput--search-first:focus \{[^}]*box-shadow:/)
  })
  it('takes the caret on load without opening the list', () => {
    expect(qo).toMatch(/quietFocus\.current = true\s*el\.focus\(\)\s*quietFocus\.current = false/)
    expect(qo).toMatch(/onFocus=\{\(\) => \{\s*if \(quietFocus\.current\) return/)
  })
  it('with a folder, Add file… and New sequence are small and normal; without one, unchanged', () => {
    expect(start).toContain("linked={quick.hasFolder} size={quick.hasFolder ? 'small' : 'normal'}")
    expect(start).toContain("className={quick.hasFolder ? 'bp3-button bp3-small bp3-icon-document' : 'bp3-button bp3-icon-document'}")
    // revised with UI prototype e: without a folder the new user's screen is folder first (one blue card), the single file a small button below it
    expect(start).toContain('{quick.supported && !quick.hasFolder ? (')
    // the button carries the mark the welcome tour points at (dataTour, src/tour/tourDefs.ts); it is still the large blue folder button
    expect(start).toContain('<ChooseFolderButton large onChoose={() => void quick.addFolder()} dataTour="welcome-folder" />')
  })
})
