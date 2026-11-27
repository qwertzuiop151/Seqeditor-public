// The Design part of the PCR window showed the primer names it had loaded when it opened: a name given in Custom cloning afterwards appeared only after a new naming or after reopening
// (side finding of the review of pcr2-10). The names are ONE store (cloning/primerNames.ts) and a window that shows them subscribes to it (pcr/useRememberedPrimerNames.ts, React's
// useSyncExternalStore on the text of the store, a primitive). The real hook is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first).
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { primerNamesSnapshot, subscribePrimerNames, withPrimerName } from '../cloning/primerNames'
import { useRememberedPrimerNames } from './useRememberedPrimerNames'

const seq = (s: string) => s.repeat(2).slice(0, 22)
const X = seq('ACGTTGCA')
const Y = seq('GGATCCAT')
const Z = seq('TTAGGCCA')
const dom = shim as { document: { body: { textContent: string } } }
const shown = () => dom.document.body.textContent

let renders = 0
function Names() {
  renders++
  const names = useRememberedPrimerNames()
  return <div>{Object.values(names).sort().join(' | ')}</div>
}

beforeEach(() => {
  renders = 0
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('a window that shows the remembered primer names', () => {
  it('shows a name that another window gave after it opened, and one that was cleared there goes', async () => {
    withPrimerName({}, X, 'oDC300')
    const m = await mount(<Names />)
    expect(shown()).toBe('oDC300')
    await settled(() => void withPrimerName({}, Y, 'oDC301')) // Custom cloning names an oligo
    expect(shown()).toBe('oDC300 | oDC301')
    await settled(() => void withPrimerName({}, Z, 'oDC302'))
    expect(shown()).toBe('oDC300 | oDC301 | oDC302')
    await settled(() => void withPrimerName({}, X, '')) // and clears the first
    expect(shown()).toBe('oDC301 | oDC302')
    await m.unmount()
  })

  it('shows a name it wrote itself the same way: the store is the one place a name lives', async () => {
    const m = await mount(<Names />)
    expect(shown()).toBe('')
    await settled(() => void withPrimerName({}, X, ' oDC310 '))
    expect(shown()).toBe('oDC310')
    await m.unmount()
  })

  it('renders when the stored names change and not otherwise: the same name written again changes nothing', async () => {
    withPrimerName({}, X, 'oDC300')
    const m = await mount(<Names />)
    const before = renders
    await settled(() => void withPrimerName({}, X, 'oDC300')) // the same text in the store
    expect(renders).toBe(before)
    await settled(() => void withPrimerName({}, X, 'oDC301'))
    expect(renders).toBeGreaterThan(before)
    expect(shown()).toBe('oDC301')
    await m.unmount()
  })
})

describe('the subscription to the stored names', () => {
  it('tells a subscriber after each write by withPrimerName, once per write, and not after it has stopped', () => {
    let told = 0
    const stop = subscribePrimerNames(() => told++)
    withPrimerName({}, X, 'oDC300')
    expect(told).toBe(1)
    withPrimerName({}, Y, 'oDC301')
    expect(told).toBe(2)
    stop()
    withPrimerName({}, Z, 'oDC302')
    expect(told).toBe(2)
  })

  it('the snapshot is the stored text: a primitive that differs exactly when the names do', () => {
    const empty = primerNamesSnapshot()
    expect(typeof empty).toBe('string')
    withPrimerName({}, X, 'oDC300')
    const one = primerNamesSnapshot()
    expect(one).not.toBe(empty)
    withPrimerName({}, X, 'oDC300')
    expect(primerNamesSnapshot()).toBe(one)
    withPrimerName({}, X, '')
    expect(primerNamesSnapshot()).not.toBe(one)
  })
})

describe('the Design part of the PCR window', () => {
  it('reads the names through the subscription and holds no copy of its own', () => {
    const view = readFileSync(join(__dirname, 'RegionDesignView.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(view).toMatch(/useRememberedPrimerNames\(\)/)
    expect(view).not.toMatch(/useState<PrimerNames>/)
    expect(view).not.toMatch(/\bloadPrimerNames\b/)
  })
})
