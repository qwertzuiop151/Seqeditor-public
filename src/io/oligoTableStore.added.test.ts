// Adding oligos to a table that is already in the set keeps everything else the entry has (03.11.2026: the oligos of a plan go into HIS OWN list; the entry of a file carries
// its path, and rebuilding the entry from name and oligos alone dropped it), and THE FILE IS THE TRUTH: an entry read from its file is replaced whole, nothing is kept that the file
// does not hold. That second half REVERSES what this file pinned for an hour on 03.11.2026 (a list of oligos "added in the app" that survived reading the file again, which is what
// left four phantom oligos in the list after a renumbering): the assertions are turned round, not deleted.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as store from './oligoTableStore'
import { entryFromFile, parseSignature, type StoredOligoTable } from './oligoTableStore'


// INVERTED 20.11.2026 (review of everything Excel): oligos were once added to an entry in the app (`withOligosAdded`); they go into the FILE only, and the function is gone.
describe('no oligos are added to an entry inside the app', () => {
  it('has no function that would do it', () => {
    expect('withOligosAdded' in store).toBe(false)
  })
})

describe('the file is the truth: an entry read from its file is replaced whole', () => {
  const mk = (n: number) => ({ name: `oDC${String(n).padStart(3, '0')}`, sequence: `ACGTGG${n.toString(4).padStart(8, '0').replace(/0/g, 'A').replace(/1/g, 'C').replace(/2/g, 'G').replace(/3/g, 'T')}TTCC` })
  const inFile = Array.from({ length: 206 }, (_, i) => mk(i + 1)) // the file as it is now: 206 oligos, the last four just written
  // what the app held on 03.11.2026 after a renumbering: the file's 206 PLUS four phantoms (the same bases under oDC204 to oDC207), and the marker an earlier build wrote
  const phantoms = [mk(200), mk(201), mk(202), mk(203)].map((o, i) => ({ name: `oDC20${4 + i}`, sequence: o.sequence }))
  const stale = { name: 'list.xlsx', path: 'C:/l/list.xlsx', active: true, parse: { oligos: [...inFile, ...phantoms], skipped: 22, sheetName: 'Sheet1' }, added: phantoms } as StoredOligoTable

  it('keeps nothing the file does not hold: the four phantoms are gone', () => {
    const entry = entryFromFile(stale, { oligos: inFile, skipped: 22, sheetName: 'Sheet1' })
    expect(entry.parse.oligos.length).toBe(206)
    expect(entry.parse.oligos).toEqual(inFile)
  })

  it('drops the marker an earlier build wrote and a failed read, and keeps identity, path and switch', () => {
    const entry = entryFromFile({ ...stale, readError: 'The file is not at C:/l/list.xlsx.' }, { oligos: inFile, skipped: 22 })
    expect('added' in entry).toBe(false)
    expect(entry.readError).toBeUndefined()
    expect(entry.name).toBe('list.xlsx')
    expect(entry.path).toBe('C:/l/list.xlsx')
    expect(entry.active).toBe(true)
  })
  // (the earlier test "reports no change when the file holds what was stored" is gone with the requirement, a project rule: nothing parsed is stored for a file list any more, so
  // there is no stored copy a read could compare with; the inverted assertions are in oligoTableStore.test.ts and oligoSources.test.ts)

  it('a changed sequence, a changed name and a different count are all changes', () => {
    const one = { oligos: inFile, skipped: 0 }
    expect(parseSignature(one)).toBe(parseSignature({ oligos: inFile.map((o) => ({ ...o })), skipped: 5 })) // the skipped count is not part of it
    expect(parseSignature(one)).not.toBe(parseSignature({ oligos: inFile.map((o, i) => (i === 100 ? { ...o, sequence: o.sequence.replace('G', 'C') } : o)), skipped: 0 }))
    expect(parseSignature(one)).not.toBe(parseSignature({ oligos: inFile.map((o, i) => (i === 100 ? { ...o, name: 'x' } : o)), skipped: 0 }))
    expect(parseSignature(one)).not.toBe(parseSignature({ oligos: inFile.slice(1), skipped: 0 }))
  })
})

describe('where the file is read again (source guards; the hook itself is mounted and run in useOligoTables.sharedSet.test.ts)', () => {
  const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n') // the sources have Windows line ends
  const hook = read('useOligoTables.ts')

  it('the set is read from its files when it appears and when the app gets the focus back', () => {
    // since 2.16.61 the read is bracketed by `reading` (the window can say that the lists are still being read, issue #197); it is still started in the same effect.
    // Whole-app review 22.11.2026: the window is first shown the set every window shares (`currentSet`: the stored sources, a file list not read yet without oligos).
    expect(hook).toMatch(/if \(!active\) return\n(?:[^\n]*\n){0,3}\s+show\(currentSet\(\)\)[^\n]*\n(?:[^\n]*\n){0,4}\s+void refreshFiles\(\)\.finally\(/)
    expect(hook).toMatch(/function currentSet\(\): StoredOligoTable\[\] \{\n\s+return unreadSources\(loadStoredOligoTables\(\), sourceReader\(\)\)/)
    expect(hook).toMatch(/setReading\(true\)\n\s+void refreshFiles\(\)/)
    expect(hook).toMatch(/window\.addEventListener\('focus', onFocus\)/)
    expect(hook).toMatch(/refreshFiles: \(\) => Promise<StoredOligoTable\[\]>/)
  })

  it('nothing is kept "in the app" any more (inverted): no keepingAdded, no message about oligos missing in the file', () => {
    for (const f of ['useOligoTables.ts', 'oligoTableStore.ts', '../tools/cloning/PlanResult.tsx']) {
      const src = read(f)
      expect(src).not.toMatch(/keepingAdded/)
      expect(src).not.toMatch(/not in the file yet/)
    }
  })

  it('the read never hands back a stored entry (inverted, issue #196): no byte-signature shortcut, no `return t` after a failed read', () => {
    expect(hook).not.toMatch(/lastBytes|bytesSignature|refreshStoredFromFiles/)
    // the read starts from the stored SOURCES (this line used to be satisfied by `unreadSources(loadStoredOligoTables(), ...)`, which contains the pattern it looked for)
    expect(hook).toMatch(/const stored = loadStoredOligoTables\(\)\n(?:[^\n]*\n){0,4}\s+const next = await readSources\(stored, sourceReader\(\)\)/)
    // and nothing read is kept once no window shows the lists
    expect(hook).toMatch(/if \(!windows\.size\) lastRead\.clear\(\)/)
    const sources = read('oligoSources.ts')
    expect(sources).not.toMatch(/catch \{\s*return t\b/)
  })

  it('Number oligos and Add to oligo tables read the files first and decide on what they find', () => {
    // the chain moved out of the view on 12.11.2026 (tools/cloning/oligoListActions.ts) and is RUN by oligoListActions.test.ts; here only that both still start with the read
    const actions = read('../tools/cloning/oligoListActions.ts')
    expect(actions.match(/await freshEntry\(args\.chosen, args\.refreshFiles, args\.readOpen\)/g)?.length).toBe(2)
    expect(actions).toMatch(/const set = await refreshFiles\(\)/)
  })

  it('both buttons stop and say why when the chosen list could not be read, instead of working from what is left of it', () => {
    const actions = read('../tools/cloning/oligoListActions.ts')
    expect(actions.match(/if \(entry\.readError\) return/g)?.length).toBe(2)
    expect(actions).toMatch(/Nothing numbered\. \$\{entry\.name\} could not be read/)
    expect(actions).toMatch(/Nothing was added\. \$\{entry\.name\} could not be read/)
  })
})
