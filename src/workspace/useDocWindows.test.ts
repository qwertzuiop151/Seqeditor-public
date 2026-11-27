// Issue #107: a document window opens maximized — EVERY one of them, not just the first. Since 03.11.2026 a TOOL window does too ("Alle Module? Alle Fenster?").
// The regression this pins is the old `maximized: ds.length === 0`, which read as "the workspace
// starts maximized" and meant the second construct of the day opened as a floating box.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { NEW_WINDOW_MAXIMIZED, coveredWindowIds, frontWindowId, hiddenWhilePicking, initialDocWindowState, minimizeToggled, nextGeometry, raised, type DocWindowState } from './useDocWindows'

describe('initialDocWindowState', () => {
  it('maximizes a document window whatever else is already open', () => {
    for (const openCount of [0, 1, 2, 7]) {
      const s = initialDocWindowState(openCount)
      expect(s.maximized).toBe(true)
      expect(s.minimized).toBe(false)
    }
  })

  it('still carries the cascade geometry — that is what un-maximizing restores to', () => {
    for (const openCount of [0, 1, 5]) {
      expect(initialDocWindowState(openCount).geometry).toEqual(nextGeometry(openCount))
    }
    // and the cascade really does move, or "restore" would stack every window on one spot
    expect(nextGeometry(1).x).toBeGreaterThan(nextGeometry(0).x)
  })
})

describe('Workspace window creation', () => {
  const src = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')

  it('creates document windows through the one helper, not by hand', () => {
    // Negative pin: the first-window-only rule must not come back at a call site.
    expect(src).not.toMatch(/maximized:\s*ds\.length === 0/)
    // Three document windows exist: opened file, design, blank sequence (Ctrl+N).
    const uses = src.match(/\.\.\.initialDocWindowState\(/g) ?? []
    expect(uses.length).toBe(3)
  })

  // The requirement turned round: this test used to say "leaves TOOL windows floating". It is inverted, not deleted, so the old rule cannot come back unseen.
  it('opens TOOL windows maximized too, from the same single value as document windows', () => {
    expect(NEW_WINDOW_MAXIMIZED).toBe(true)
    expect(src).toMatch(/kind, title, geometry, z: newZ, minimized: false, maximized: NEW_WINDOW_MAXIMIZED/)
    expect(src).not.toMatch(/kind, title, geometry, z: newZ, minimized: false, maximized: false/)
  })

  it('still sizes a tool window for un-maximizing: the geometry is kept', () => {
    expect(src).toMatch(/const geometry = \{ x: Math\.max\(10, Math\.round\(\(cw - w\) \/ 2\)\)/)
  })

  it('has no other place that creates a window with its own maximized value', () => {
    // every `setDocs((ds) => [...ds, {` that adds a window goes through initialDocWindowState or openToolWindow's NEW_WINDOW_MAXIMIZED
    expect((src.match(/maximized: (true|false)\b/g) ?? []).length).toBeLessThanOrEqual(1) // the one `patch(d.id, { maximized: true })`
  })
})

// Issue #133: the window "counted as selected" was a SECOND piece of state beside the stacking
// order, and the two drifted apart. The pins below are in two halves on purpose: what the one
// definition means, and that no call site assigns focus beside it — a rule that only holds while
// nobody writes `setFocusedId` again is not a rule.
describe('frontWindowId — the one definition of "the window in front"', () => {
  const w = (id: string, z: number, minimized = false): DocWindowState => ({
    id,
    title: id,
    kind: 'sequence',
    geometry: nextGeometry(0),
    z,
    minimized,
    maximized: true,
  })

  it('is the top of the stack, not the last one created', () => {
    // The reported sequence: three windows, the middle one raised and then closed. Array order says
    // "c", the stack says "a" — and "a" is what is on screen.
    expect(frontWindowId([w('a', 4), w('c', 3)])).toBe('a')
  })

  it('skips a minimized window even though its strip keeps the highest z', () => {
    // The other half of the report: minimizing the focused window used to leave focus on it, so
    // Save wrote a construct that was a 30 px title bar at the time.
    expect(frontWindowId([w('a', 6, true), w('b', 3)])).toBe('b')
  })

  it('is null when nothing is showing — an honest "no window" beats acting on an unseen one', () => {
    expect(frontWindowId([])).toBeNull()
    expect(frontWindowId([w('a', 2, true), w('b', 1, true)])).toBeNull()
  })

  it('does not depend on the order the windows happen to sit in', () => {
    const set = [w('a', 1), w('b', 9), w('c', 5)]
    expect(frontWindowId(set)).toBe('b')
    expect(frontWindowId([...set].reverse())).toBe('b')
  })
})

describe('nobody keeps a second copy of the focus', () => {
  const hook = readFileSync(new URL('./useDocWindows.ts', import.meta.url), 'utf8')
  const ws = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')

  it('derives focusedId from the stack instead of storing it', () => {
    expect(hook).toMatch(/focusedId = useMemo\(\(\) => frontWindowId\(docs\)/)
    expect(hook).not.toMatch(/useState<string \| null>/)
    expect(hook).not.toMatch(/setFocusedId/)
  })

  it('leaves no call site assigning focus by hand', () => {
    expect(ws).not.toMatch(/setFocusedId/)
    // The exact expression that caused it: refocusing by ARRAY position after a close.
    expect(ws).not.toMatch(/rest\[rest\.length - 1\]/)
  })

  it('raises AND un-minimizes in one dispatch, so focus cannot land on a hidden window', () => {
    // Since 2026-10-10 through the pure `raised` (which also restores a remembered maximized state):
    // still ONE setDocs, and the raised window is never left minimized.
    expect(hook).toMatch(/const focus = \(id: string\) => \{[\s\S]*?setDocs\([\s\S]*?raised\(\w+, z\)/)
    // 04.11.2026: a window already in front and shown returns the SAME list (no re-render of the workspace)
    expect(hook).toMatch(/const focus = \(id: string\) => \{[\s\S]*?!\w+\.minimized && frontWindowId\(ds\) === id\) return ds/)
    expect(raised({ minimized: true, maximized: false, z: 1 }, 2).minimized).toBe(false)
  })
})

// Newcomer audit 2026-10-10: a maximized window, minimized and restored, came back as a small
// floating box ("is that a fault?"). Both ways back — the minimize button and a pill click — restore it.
describe('minimize keeps a window maximized', () => {
  const max = { minimized: false, maximized: true, z: 1 }
  it('minimize then the restore button → maximized again', () => {
    const min = minimizeToggled(max)
    expect(min.minimized).toBe(true)
    expect(min.maximized).toBe(false) // a minimized window is never DRAWN maximized
    const back = minimizeToggled(min)
    expect(back.minimized).toBe(false)
    expect(back.maximized).toBe(true)
  })
  it('minimize then a pill click → maximized again', () => {
    const back = raised(minimizeToggled(max), 5)
    expect(back).toMatchObject({ minimized: false, maximized: true, z: 5 })
  })
  it('a floating window stays floating', () => {
    const back = raised(minimizeToggled({ minimized: false, maximized: false, z: 1 }), 2)
    expect(back.maximized).toBe(false)
  })
})

// Issues #193 to #195 (10.11.2026): with 15 to 20 windows open, all maximized, every one was laid out and painted although one can be seen, and parts of the app showed only the
// background colour. A window that a maximized window above it covers completely is not painted (visibility: hidden: it keeps its size, its scroll positions and its measurements).
describe('coveredWindowIds: what lies under a maximized window is not painted', () => {
  const w = (id: string, z: number, o: { minimized?: boolean; maximized?: boolean } = {}) => ({ id, z, minimized: o.minimized ?? false, maximized: o.maximized ?? true })

  it('every maximized window but the top one is covered', () => {
    expect([...coveredWindowIds([w('a', 1), w('b', 2), w('c', 3)])].sort()).toEqual(['a', 'b'])
  })

  it('nothing is covered while no window is maximized', () => {
    expect(coveredWindowIds([w('a', 1, { maximized: false }), w('b', 2, { maximized: false })]).size).toBe(0)
  })

  it('a floating window above the topmost maximized one is shown, and so is the maximized one under it', () => {
    const covered = coveredWindowIds([w('a', 1), w('b', 2), w('float', 3, { maximized: false })])
    expect([...covered]).toEqual(['a'])
  })

  it('a floating window UNDER a maximized one is covered', () => {
    expect([...coveredWindowIds([w('float', 1, { maximized: false }), w('b', 2)])]).toEqual(['float'])
  })

  it('a minimized window covers nothing (its strip is 30 px), so the windows under it stay shown', () => {
    const covered = coveredWindowIds([w('a', 1), w('b', 2), w('gone', 3, { minimized: true, maximized: false })])
    expect([...covered]).toEqual(['a'])
    expect(coveredWindowIds([w('a', 1), w('gone', 2, { minimized: true, maximized: true })]).size).toBe(0)
  })

  it('the window in front is never covered, whatever the stack looks like (the same list, in every order, with random states)', () => {
    let seed = 20261110
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed / 2 ** 32)
    for (let round = 0; round < 300; round++) {
      const docs = Array.from({ length: 1 + Math.floor(rnd() * 20) }, (_, i) => ({ id: 'w' + i, z: i + 1, minimized: rnd() < 0.2, maximized: rnd() < 0.7, title: '', kind: 'sequence', geometry: nextGeometry(0) })) as DocWindowState[]
      const front = frontWindowId(docs)
      const shuffled = [...docs].sort(() => rnd() - 0.5)
      const covered = coveredWindowIds(shuffled)
      if (front) expect(covered.has(front)).toBe(false)
      // and exactly one window is shown among the maximized, showing ones: the topmost
      const shownMax = docs.filter((d) => d.maximized && !d.minimized && !covered.has(d.id))
      expect(shownMax.length).toBeLessThanOrEqual(1)
    }
  })

  it('nothing is covered in an empty workspace', () => {
    expect(coveredWindowIds([]).size).toBe(0)
  })

  // Pick from map: the tool windows are hidden (display none) so that the map under them can be clicked. A hidden window covers nothing; counted as covering, the construct windows
  // under a maximized tool window would be hidden too and the map could not be seen at all. The Workspace leaves the hidden windows out of the computation.
  it('a tool window hidden for "pick from map" covers nothing: the construct windows under it stay shown', () => {
    const docs = [
      { id: 'map', z: 1, minimized: false, maximized: true, kind: 'sequence' },
      { id: 'other', z: 2, minimized: false, maximized: true, kind: 'sequence' },
      { id: 'tool', z: 3, minimized: false, maximized: true, kind: 'pcr' },
    ]
    expect([...coveredWindowIds(docs)].sort()).toEqual(['map', 'other']) // without the rule the map is covered by the tool that is hidden
    const shown = docs.filter((d) => !hiddenWhilePicking(d.kind))
    expect([...coveredWindowIds(shown)]).toEqual(['map']) // with it only the window under the topmost construct is covered
    expect(hiddenWhilePicking('sequence')).toBe(false)
    expect(hiddenWhilePicking('design')).toBe(false)
    expect(hiddenWhilePicking('pcr')).toBe(true)
  })

  it('the Workspace uses the one predicate for the hidden prop and for the covered set', () => {
    const ws = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')
    expect(ws).toMatch(/coveredWindowIds\(docs\.filter\(\(d\) => !\(pickingPrimer && hiddenWhilePicking\(d\.kind\)\)\)\)/)
    expect(ws).toMatch(/hidden=\{pickingPrimer && hiddenWhilePicking\(d\.kind\)\}/)
    expect(ws).not.toMatch(/d\.kind !== 'sequence' && d\.kind !== 'design'/)
  })

  it('is wired: the Workspace derives the set from the windows and each window is told, which paints it hidden (not display: none)', () => {
    const ws = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')
    const win = readFileSync(new URL('./DocWindow.tsx', import.meta.url), 'utf8')
    expect(ws).toMatch(/const coveredIds = useMemo\(\(\) => coveredWindowIds\(/)
    expect(ws).toMatch(/covered=\{coveredIds\.has\(d\.id\)\}/)
    expect(win).toMatch(/visibility: covered \? 'hidden' : undefined/)
    // not display: none, which would reset the scroll positions of what is inside
    expect(win).not.toMatch(/display: covered/)
  })
})
