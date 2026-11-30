// The window's side of a savable tool window (workspace/useToolDocument.ts): it registers ONCE, on mount; what it hands over is the window as it is on screen NOW (a document made at every render, read through
// a ref), a change of what the unsaved-changes guard compares is announced, and Save waits for a plan that is still on its way and ends the wait when the plan lands or the window is closed.
// The real hook is mounted with react-dom on a DOM stand-in (headlessDomForComponentTests.ts, imported first).
import { mount } from './headlessDomForComponentTests'
import { describe, expect, it } from 'vitest'
import { subscribeToolDocumentChanges, toolDocumentOf, type ToolDocument } from './toolDocuments'
import { useToolDocument } from './useToolDocument'

const payload = {}
const docOf = (text: string, empty: string | null = null): Omit<ToolDocument, 'settled'> => ({ serialize: () => text, snapshot: () => ({ kind: 'cloning', parts: [], method: text, steps: '', enzymes: '', overhangs: '', junctionEnzymes: '', list: [], oligoNames: '' }), emptyReason: () => empty })

function Probe({ doc, waiting }: { doc: Omit<ToolDocument, 'settled'>; waiting?: boolean }) {
  useToolDocument(payload, doc, waiting)
  return null
}
const tick = () => new Promise<void>((r) => setTimeout(r, 120))
const isPending = async (p: Promise<void>) => (await Promise.race([p.then(() => false), tick().then(() => true)])) as boolean

describe('a window that is a document of its own', () => {
  it('registers on mount, hands over the window as it is NOW (not as it was when it registered), and is out of the registry when it is closed', async () => {
    const { render, unmount } = await mount(<Probe doc={docOf('one')} />)
    expect(toolDocumentOf(payload)?.serialize()).toBe('one')
    await render(<Probe doc={docOf('two', 'nothing here')} />)
    expect(toolDocumentOf(payload)?.serialize()).toBe('two')
    expect(toolDocumentOf(payload)?.emptyReason()).toBe('nothing here')
    await unmount()
    expect(toolDocumentOf(payload)).toBeNull()
  })

  it('announces a change of what the guard compares, and says nothing for a draw that changed nothing', async () => {
    let told = 0
    const stop = subscribeToolDocumentChanges(() => told++)
    const { render, unmount } = await mount(<Probe doc={docOf('a')} />)
    const afterMount = told
    expect(afterMount).toBeGreaterThanOrEqual(1) // the window exists: the Workspace asks again whether Save is possible
    await render(<Probe doc={docOf('a')} />)
    expect(told).toBe(afterMount)
    await render(<Probe doc={docOf('b')} />)
    expect(told).toBe(afterMount + 1)
    await unmount()
    stop()
  })

  it('Save waits for a plan that is on its way and goes on when it has landed', async () => {
    const { render, unmount } = await mount(<Probe doc={docOf('x')} waiting />)
    const wait = toolDocumentOf(payload)!.settled!()
    expect(await isPending(wait)).toBe(true)
    await render(<Probe doc={docOf('x')} waiting={false} />)
    await wait
    expect(await isPending(toolDocumentOf(payload)!.settled!())).toBe(false)
    await unmount()
  })

  it('a wait ends when the window is closed (nobody is waited for any more)', async () => {
    const { unmount } = await mount(<Probe doc={docOf('y')} waiting />)
    const wait = toolDocumentOf(payload)!.settled!()
    expect(await isPending(wait)).toBe(true)
    await unmount()
    await wait
  })
})
