// The "Planning ..." line and the dimming of the plan from before in the Custom cloning window (choice "C" of 25.11.2026 from three pictures): they come only
// when the plan is still not there after PLANNING_SHOWN_AFTER_MS, so that a plan that lands within a few milliseconds (the usual case: 1 to 5 ms for 3 to 8 parts) does
// not make the right column blink and jump at every rename, move or choice. The REAL hook is mounted (react-dom on a container that does nothing), the timers are
// advanced by hand; the window's own use of it is pinned at the end and measured in the packaged build (dev/harness/ui-review-stage2-package5-planning-line-checks.mjs).
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { OLD_PLAN_OPACITY, PLANNING_NOTE_TEXT, PLANNING_SHOWN_AFTER_MS, useShownAfterDelay } from './planningDisplay'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as Record<string, unknown>).window = { HTMLIFrameElement: class {} } // react-dom reads window.event for the priority of an update and window.HTMLIFrameElement when it commits
const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })

function mountProbe(ms = PLANNING_SHOWN_AFTER_MS) {
  const seen: boolean[] = []
  function Probe({ on }: { on: boolean }) {
    const shown = useShownAfterDelay(on, ms)
    seen.push(shown)
    return null
  }
  const root: Root = createRoot(fakeContainer() as unknown as Element)
  return {
    seen,
    last: () => seen[seen.length - 1],
    set: (on: boolean) => act(async () => root.render(createElement(Probe, { on }))),
    advance: (t: number) => act(async () => void vi.advanceTimersByTime(t)),
    unmount: () => act(async () => root.unmount()),
  }
}

beforeEach(() => {
  // only the timer the hook uses: React's own scheduling inside act() must stay real
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useShownAfterDelay', () => {
  it('is not shown before the delay is over and is shown when it is', async () => {
    const p = mountProbe()
    await p.set(true)
    expect(p.last()).toBe(false)
    await p.advance(PLANNING_SHOWN_AFTER_MS - 1)
    expect(p.last()).toBe(false)
    await p.advance(1)
    expect(p.last()).toBe(true)
    await p.unmount()
  })

  it('is gone at once when the wait is over', async () => {
    const p = mountProbe()
    await p.set(true)
    await p.advance(PLANNING_SHOWN_AFTER_MS)
    expect(p.last()).toBe(true)
    await p.set(false)
    expect(p.last()).toBe(false)
    await p.unmount()
  })

  it('never shows a wait that ends before the delay (the usual plan: a few milliseconds)', async () => {
    const p = mountProbe()
    for (let i = 0; i < 5; i++) {
      await p.set(true)
      await p.advance(10)
      await p.set(false)
      await p.advance(PLANNING_SHOWN_AFTER_MS * 2)
    }
    expect(p.seen.includes(true)).toBe(false)
    await p.unmount()
  })

  it('starts the count again for the next wait', async () => {
    const p = mountProbe()
    await p.set(true)
    await p.advance(PLANNING_SHOWN_AFTER_MS - 50)
    await p.set(false)
    await p.set(true)
    await p.advance(PLANNING_SHOWN_AFTER_MS - 50)
    expect(p.last()).toBe(false)
    await p.advance(50)
    expect(p.last()).toBe(true)
    await p.unmount()
  })

  it('counts a wait that goes on through new draws from its start (a newer plan asked for while one is on its way)', async () => {
    const p = mountProbe()
    await p.set(true)
    await p.advance(60)
    await p.set(true)
    await p.advance(60)
    await p.set(true)
    expect(p.last()).toBe(false)
    await p.advance(PLANNING_SHOWN_AFTER_MS - 120)
    expect(p.last()).toBe(true)
    await p.unmount()
  })
})

describe('what was chosen', () => {
  it('is the line "Planning ..." and the plan from before at 45 % (variant C of the picture)', () => {
    expect(PLANNING_NOTE_TEXT).toBe('Planning ...')
    expect(OLD_PLAN_OPACITY).toBe(0.45)
  })

  it('is what the Custom cloning window draws while the plan is pending', () => {
    const view = readFileSync(new URL('./CloningView.tsx', import.meta.url), 'utf8')
    expect(view).toContain('useCloningPlan(job, parts)')
    expect(view).toContain('useShownAfterDelay(pending, PLANNING_SHOWN_AFTER_MS)')
    expect(view).toMatch(/\{planning && <div style=\{\{ \.\.\.toolMuted, flex: 'none' \}\}>\{PLANNING_NOTE_TEXT\}<\/div>\}/)
    expect(view).toContain('opacity: planning ? OLD_PLAN_OPACITY : undefined')
  })
})
