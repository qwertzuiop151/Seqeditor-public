// Bases typed while a save is still being written still count as unsaved (whole-app review level C, finding c1-04).
//
// The save of a sequence window builds its text (or .sbd bytes) at once and then waits for the write; a scanner, the search indexer or a
// sync client holding the file can make that wait seconds long. The window was marked clean when the write resolved, by a snapshot of the
// window AT THAT MOMENT: bases typed during the write were in the baseline but not in the file, no dot, no question on close, and the
// edit was gone. The baseline must be the content the text was built from.
//
// Two parts. (1) The mechanism, with real code: useDirtyDocs (its hooks run through react-dom/server), sequenceSnapshot (the Workspace's
// snapshot of a sequence window), saveGenbankTo (the GenBank save) behind a native bridge whose write waits; the Workspace hands the
// written content to useDirtyDocs by answering its snapshot request with it for the one markClean call. (2) The Workspace wiring, read from
// its source (the Workspace cannot be mounted in this test environment): the content is taken from the object every writer builds from,
// the writers take that object instead of reading the window again, and no caller marks the window clean with its live content after a
// save.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { useDirtyDocs, type DirtyDocs } from './useDirtyDocs'
import { sequenceSnapshot, type DocSnapshot } from './describeChanges'
import { saveGenbankTo } from '../io/saveGenbank'

afterEach(() => vi.unstubAllGlobals())

const here = path.dirname(fileURLToPath(import.meta.url))
const workspace = fs.readFileSync(path.join(here, 'Workspace.tsx'), 'utf8')
/** The body of a `const name = ...` arrow function in the Workspace source, up to the next line that closes at two spaces of indent. */
const bodyOf = (name: string) => {
  const start = workspace.indexOf(`  const ${name} = `)
  expect(start, `${name} in Workspace.tsx`).toBeGreaterThanOrEqual(0)
  const end = workspace.slice(start).search(/\r?\n {2}\}\r?\n/)
  return workspace.slice(start, start + end)
}

const doc = (sequence: string) => ({ name: 'pSYN5', circular: true, sequence, features: [], primers: [] })

describe('the baseline after a save is the content that was written', () => {
  it('bases typed during a slow write leave the window unsaved; without typing it is clean', async () => {
    for (const typeDuringWrite of [false, true]) {
      let live = doc('acgt'.repeat(30))
      let pinned: DocSnapshot | undefined
      let hook!: DirtyDocs<DocSnapshot>
      renderToString(createElement(() => {
        hook = useDirtyDocs(() => pinned ?? sequenceSnapshot(live), () => ['w'])
        return null
      }))
      hook.markClean('w')
      live = { ...live, sequence: 'gggg' + live.sequence } // the edit that is saved
      let written = ''
      vi.stubGlobal('window', {
        toastr: { success: vi.fn(), error: vi.fn() },
        seqEditorNative: { saveDialog: async () => null, writeFile: async (_p: string, text: string) => { await new Promise((r) => setTimeout(r, 30)); written = text; return true } },
      })
      // what the Workspace does: the content is taken from the object the text is built from, before the write starts
      const savedContent = sequenceSnapshot(live)
      const saving = saveGenbankTo(live as never, { nativePath: 'C:\\constructs\\pSYN5.gb' })
      if (typeDuringWrite) live = { ...live, sequence: live.sequence + 'ttttt' } // typed before the write resolved
      expect(await saving).toBe(true)
      pinned = savedContent
      hook.markClean('w')
      pinned = undefined
      const basesOnDisk = written.split(/^ORIGIN.*$/m)[1].replace(/[^acgt]/gi, '').length
      expect(basesOnDisk).toBe(124)
      expect(hook.isDirty('w')).toBe(typeDuringWrite)
      expect(hook.baselineOf('w')).toEqual(savedContent)
    }
  })
})

describe('the Workspace marks a saved window clean with the content it wrote', () => {
  it('saveDoc takes the content from the object every writer builds from, right where it reads the window', () => {
    expect(bodyOf('saveDoc')).toMatch(/const seq = liveSeq\(id\)[\s\S]{0,400}?writtenContent\.current\[id\] = contentSnapshot\(seq\)/)
  })

  it('the .sbd writers take that object instead of reading the window again after a dialog', () => {
    for (const writer of ['saveSbdDoc', 'writeSbdToPath']) expect(bodyOf(writer)).not.toMatch(/liveSeq\(/)
    expect(bodyOf('saveDoc')).toMatch(/saveSbdDoc\(id, doc\.title, false, seq\)/)
    expect(bodyOf('saveDoc')).toMatch(/writeSbdToPath\(id, doc\.title, chosen, seq\)/)
  })

  it('a save that succeeded is marked clean with the written content, and no caller marks it again with the live one', () => {
    expect(bodyOf('saveSettled')).toMatch(/if \(ok\) markSaved\(id\)/)
    for (const caller of ['doSave', 'doSaveAs', 'saveSbdDoc']) expect(bodyOf(caller)).not.toMatch(/markClean\(/)
    expect(bodyOf('saveAndClose')).toMatch(/if \(!ok\) markClean\(id\)/)
  })
})
