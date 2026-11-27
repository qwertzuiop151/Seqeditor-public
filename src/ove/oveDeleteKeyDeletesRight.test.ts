// Drift guard for issue #185: OVE bound ["backspace", "del"] to ONE handler, so the Delete key removed the base LEFT of the caret exactly as
// Backspace does. The fork binds them apart: Delete removes the base RIGHT of the caret, never past the end of the sequence, and a marked
// range goes in the first press as with Backspace. The editor is a class component the node environment cannot mount, so the wiring is read
// from the source; the behaviour itself is measured in the packaged build (dev/harness/delete-key-deletes-right-packaged-build.cjs).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const fork = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
const linked = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')

describe.each([
  ['the fork source', fork],
  ['the bundle the app loads', linked],
])('Delete removes the base right of the caret (issue #185): %s', (_name, src) => {
  it('binds Backspace and Delete to different handlers', () => {
    expect(src).not.toMatch(/combokeys\.bind\(\["backspace", "del"\]/)
    expect(src).toMatch(/combokeys\.bind\("backspace", \(event\) => \{\s*this\.handleDnaDelete\(event\);/)
    expect(src).toMatch(/combokeys\.bind\("del", \(\) => \{\s*this\.handleDnaDeleteForward\(\);/)
  })

  it('the forward delete takes the bases right of the caret, clamped at the end, and keeps the held-key batching', () => {
    expect(src).toMatch(/_tgDeleteN", .*\(count, forward = false\)/)
    expect(src).toMatch(/rangeToDelete = \{ start: caretPosition2, end: caretPosition2 \+ n \* unit - 1 \}/)
    expect(src).toMatch(/if \(forward && !\(selectionLayer2\.start > -1\) && \(caretPosition2 < 0 \|\| caretPosition2 >= sequenceLength\)\) return;/)
    expect(src).toMatch(/this\._tgPendingKind = "delf";/)
    // typing and Backspace flush a pending forward delete first, so the three never mix inside one commit
    expect(src).toMatch(/this\._tgPendingKind === "del" \|\| this\._tgPendingKind === "delf"\) yield this\._tgFlushPending/)
    expect(src).toMatch(/this\._tgPendingKind === "ins" \|\| this\._tgPendingKind === "delf"\) yield this\._tgFlushPending/)
  })
})

describe('the fork documents it', () => {
  it('FORK.md lists the patch', () => {
    expect(readFileSync(resolve(root, 'vendor/ove/FORK.md'), 'utf8')).toMatch(/#185/)
  })
})
