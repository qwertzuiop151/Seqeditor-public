// Enter in the Tools search does what a click on the top row does (review finding workspace-bars-and-dialogs-08).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { enterTarget, toolsMenuAction } from './toolsMenuAction'

type Item = { label: string; needs: { gate: 'none' | 'construct' | 'selection'; target: string }; anySelection?: boolean }
const annotate: Item = { label: 'Annotate primers', needs: { gate: 'construct', target: 'a construct' } }
const pcr: Item = { label: 'PCR', needs: { gate: 'construct', target: 'a construct' } }
const cloning: Item = { label: 'Custom cloning', needs: { gate: 'none', target: 'sequences' } }
const blast: Item = { label: 'BLAST', needs: { gate: 'selection', target: 'a selection' }, anySelection: true }

const none = { constructId: null as string | null, hasBaseSelection: false }
const seq = { constructId: 'doc1' as string | null, hasBaseSelection: false }
// what itemUnavailableReason says for these gates
const reasonOf = (ctx: typeof none | typeof seq) => (item: Item) =>
  item.needs.gate === 'none' ? null : ctx.constructId && item.needs.gate === 'construct' ? null : 'Open a construct first'

describe('Tools menu: Enter and click agree', () => {
  it('with no construct open, Enter queues the top hit instead of running a lower-ranked module', () => {
    const hits = [annotate, pcr, cloning].map((item) => ({ item }))
    const t = enterTarget(hits, none, reasonOf(none))
    expect(t?.item.label).toBe('Annotate primers')
    expect(t?.action).toBe('queue')
  })

  it('a query whose only hits work on a construct still does something on Enter', () => {
    const t = enterTarget([{ item: annotate }], none, reasonOf(none))
    expect(t).toEqual({ item: annotate, action: 'queue' })
  })

  it('with a construct open, Enter runs the top hit (control)', () => {
    const t = enterTarget([annotate, cloning].map((item) => ({ item })), seq, reasonOf(seq))
    expect(t).toEqual({ item: annotate, action: 'run' })
  })

  it('UI prototype N1: a module window in front with a construct open runs on that construct instead of queueing', () => {
    // constructId is set by constructForModules although the front window is a module window
    expect(toolsMenuAction(annotate, seq, null)).toBe('run')
  })

  it('a module with gate none runs, and BLAST on a base selection runs instead of queueing', () => {
    expect(toolsMenuAction(cloning, none, null)).toBe('run')
    expect(toolsMenuAction(blast, { ...none, hasBaseSelection: true }, null)).toBe('run')
    expect(toolsMenuAction(blast, seq, 'Select a region first')).toBeNull()
  })

  it('TopBar uses the one decision for the row click and for Enter', () => {
    const src = readFileSync(new URL('./TopBar.tsx', import.meta.url), 'utf8')
    expect(src).toContain('enterTarget(')
    expect(src).toContain('toolsMenuAction(')
    expect(src).not.toMatch(/hits\.find\(\(h\) => itemEnabled\(h\.item, ctx\)\)/)
  })
})
