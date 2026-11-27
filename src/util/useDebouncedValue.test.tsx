// useDebouncedValue: the settled copy of a value that a field is typed into, as the Golden Gate search, the library search, the FASTQ reads filter and the codon seed use it. The real hook
// is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first) over fake timers.
import { mount, settled } from '../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDebouncedValue } from './useDebouncedValue'

const dom = shim as { document: { body: { textContent: string } } }
const shown = () => dom.document.body.textContent

let setNow: (now: string) => void = () => {}
function Probe({ value, ms }: { value: string; ms: number }) {
  const [settledValue, set] = useDebouncedValue(value, ms)
  setNow = set
  return <div>{settledValue}</div>
}

const wait = (ms: number) => settled(() => void vi.advanceTimersByTime(ms))

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('the settled copy of a value', () => {
  it('is the value itself in the first render', async () => {
    const m = await mount(<Probe value="first" ms={120} />)
    expect(shown()).toBe('first')
    await m.unmount()
  })

  it('follows a change once it has stood still for the pause, and not before', async () => {
    const m = await mount(<Probe value="a" ms={120} />)
    await m.render(<Probe value="ab" ms={120} />)
    expect(shown()).toBe('a')
    await wait(119)
    expect(shown()).toBe('a')
    await wait(1)
    expect(shown()).toBe('ab')
    await m.unmount()
  })

  it('starts its pause again with every change: only the last value arrives, the pause after the last change', async () => {
    const m = await mount(<Probe value="a" ms={120} />)
    await m.render(<Probe value="ab" ms={120} />)
    await wait(100)
    await m.render(<Probe value="abc" ms={120} />)
    await wait(100)
    expect(shown()).toBe('a') // 200 ms after the first change, but 100 after the last
    await wait(20)
    expect(shown()).toBe('abc')
    await m.unmount()
  })

  it('keeps the pause it was given (a longer one for the seed of a slow computation)', async () => {
    const m = await mount(<Probe value="1" ms={400} />)
    await m.render(<Probe value="2" ms={400} />)
    await wait(399)
    expect(shown()).toBe('1')
    await wait(1)
    expect(shown()).toBe('2')
    await m.unmount()
  })

  it('can be set at once together with the value: no filter of the old text is left for the pause', async () => {
    const m = await mount(<Probe value="gfp" ms={120} />)
    await m.render(<Probe value="gfp promoter" ms={120} />)
    await wait(120)
    expect(shown()).toBe('gfp promoter')
    // the field is emptied by an action: the value and the settled copy are cleared in the same step
    await settled(() => setNow(''))
    await m.render(<Probe value="" ms={120} />)
    expect(shown()).toBe('')
    await wait(500)
    expect(shown()).toBe('')
    await m.unmount()
  })

  it('leaves no timer behind when the window closes', async () => {
    const m = await mount(<Probe value="a" ms={120} />)
    await m.render(<Probe value="ab" ms={120} />)
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    await m.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
