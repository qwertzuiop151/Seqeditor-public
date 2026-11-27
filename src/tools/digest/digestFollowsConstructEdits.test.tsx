// The Digest window digests the sequence its constructs hold NOW: an edit made in a construct's window after the Digest window was
// started reaches the candidates and the applied set (whole-app review packet 3, digest-12: the window kept the copy taken at start).
//
// The real useLiveCandidates is mounted under a react-redux Provider with a store shaped like OVE's (`VectorEditor[editorName]`), on the
// DOM stand-in; an edit is a store update, as in the app.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { legacy_createStore as createStore } from 'redux'
import { Provider } from 'react-redux'
import { useLiveCandidates, withLiveSequence } from './useLiveCandidates'
import type { PlasmidInput } from './comparator'

type S = { VectorEditor: Record<string, { sequenceData: { sequence: string } }> }
const reducer = (s: S = { VectorEditor: { 'win-1': { sequenceData: { sequence: 'AAAACCCC' } } } }, a: { type: string; seq?: string }): S =>
  a.type === 'edit' ? { VectorEditor: { ...s.VectorEditor, 'win-1': { sequenceData: { sequence: a.seq! } } } } : a.type === 'close' ? { VectorEditor: {} } : s

const CANDIDATES: PlasmidInput[] = [
  { key: 'win-1', title: 'pDC011.gb', sequence: 'AAAACCCC', circular: true },
  { title: 'pFolder.gb', sequence: 'TTTT', circular: true },
]
let seen: PlasmidInput[] = []
let renders = 0
function Probe() {
  seen = useLiveCandidates(CANDIDATES)
  renders++
  return null
}

describe('Digest window and edits of its constructs', () => {
  it('follows an edit, keeps the copy of a closed window, and ignores unrelated store updates', async () => {
    const store = createStore(reducer as never)
    const m = await mount(
      <Provider store={store}>
        <Probe />
      </Provider>,
    )
    expect(seen[0].sequence).toBe('AAAACCCC')
    await settled(() => void store.dispatch({ type: 'edit', seq: 'AAGAATTCCC' }))
    expect(seen[0].sequence).toBe('AAGAATTCCC')
    expect(seen[1]).toBe(CANDIDATES[1])
    // the applied set (taken over with "Use selection") follows by key
    expect(withLiveSequence(CANDIDATES[0], seen).sequence).toBe('AAGAATTCCC')
    expect(withLiveSequence(CANDIDATES[1], seen)).toBe(CANDIDATES[1])
    const before = renders
    await settled(() => void store.dispatch({ type: 'caret' }))
    expect(renders).toBe(before)
    await settled(() => void store.dispatch({ type: 'close' }))
    expect(seen[0].sequence).toBe('AAAACCCC')
    await m.unmount()
  })

  it('the Digest window reads its candidates and applied plasmids through it', () => {
    const src = readFileSync(resolve(__dirname, 'DigestWorkbenchView.tsx'), 'utf8')
    expect(src).toMatch(/useLiveCandidates\(payload\.candidates\)/)
    expect(src).toMatch(/withLiveSequence\(/)
    expect(src).not.toMatch(/usePlasmidSelection\(payload\.candidates/)
  })
})
