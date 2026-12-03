// Issue #226: the chosen parts and the product name of the Modular cloning window belong to the overhang system they were chosen under. The window held ONE list through every change of the
// system; a part chosen under GreenGate stayed chosen under GreenBraid (where it fits no slot) and was listed under that ring. The real hook is mounted with react-dom on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts), the window's source is read for the one thing a hook test cannot see: that the window takes its two values from the hook.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { useAssemblyOfEachSystem } from './useAssemblyOfEachSystem'
import { pageText } from '../../workspace/headlessDomNodesForComponentTests'
import type { ChosenPart } from './chosenParts'

const part = (rel: string): ChosenPart => ({ folder: 'F:/kit', rel })

type Api = ReturnType<typeof useAssemblyOfEachSystem>
let api: Api
function Window({ system, opening }: { system: string; opening?: { parts: ChosenPart[]; productName: string } }) {
  api = useAssemblyOfEachSystem(system, opening ?? { parts: [], productName: '' })
  return <div>{`${system} | ${api.selected.map((p) => p.rel).join(',')} | ${api.productName}`}</div>
}

let open: Awaited<ReturnType<typeof mount>> | null = null
afterEach(async () => {
  await open?.unmount()
  open = null
})

describe('the assembly of each overhang system', () => {
  it('a system the user has not chosen anything under starts empty, whatever another system holds', async () => {
    open = await mount(<Window system="greengate" />)
    await settled(() => api.setSelected([part('pP1.gb'), part('pP2.gb')]))
    await settled(() => api.setProductName('pGG-product'))
    expect(pageText()).toBe('greengate | pP1.gb,pP2.gb | pGG-product')
    await open.render(<Window system="greenbraid" />)
    expect(pageText()).toBe('greenbraid |  | ')
  })

  it('choosing the first system again brings back its parts and its name, and the other keeps its own', async () => {
    open = await mount(<Window system="greengate" />)
    await settled(() => api.setSelected([part('pP1.gb')]))
    await settled(() => api.setProductName('first'))
    await open.render(<Window system="greenbraid" />)
    await settled(() => api.setSelected((was) => [...was, part('pB1.gb'), part('pB2.gb')]))
    await settled(() => api.setProductName('second'))
    expect(pageText()).toBe('greenbraid | pB1.gb,pB2.gb | second')
    await open.render(<Window system="greengate" />)
    expect(pageText()).toBe('greengate | pP1.gb | first')
    await open.render(<Window system="greenbraid" />)
    expect(pageText()).toBe('greenbraid | pB1.gb,pB2.gb | second')
  })

  it('removing every part under one system leaves the other system as it was', async () => {
    open = await mount(<Window system="greengate" />)
    await settled(() => api.setSelected([part('pP1.gb')]))
    await open.render(<Window system="greenbraid" />)
    await settled(() => api.setSelected([part('pB1.gb')]))
    await settled(() => api.setSelected([]))
    await settled(() => api.setProductName(''))
    expect(pageText()).toBe('greenbraid |  | ')
    await open.render(<Window system="greengate" />)
    expect(pageText()).toBe('greengate | pP1.gb | ')
  })

  it('a window that opens with an assembly (a saved window) holds it under the system it opens with, and under no other', async () => {
    open = await mount(<Window system="user-mine" opening={{ parts: [part('pX.gb')], productName: 'saved' }} />)
    expect(pageText()).toBe('user-mine | pX.gb | saved')
    await open.render(<Window system="greengate" opening={{ parts: [part('pX.gb')], productName: 'saved' }} />)
    expect(pageText()).toBe('greengate |  | ')
  })

  it('a setter that changes nothing does not make a new state: the same list stays the same list', async () => {
    open = await mount(<Window system="greengate" />)
    await settled(() => api.setSelected([part('pP1.gb')]))
    const before = api.selected
    await settled(() => api.setSelected((was) => was))
    expect(api.selected).toBe(before)
  })
})

describe('the Modular cloning window', () => {
  const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')

  it('takes its chosen parts and its product name from the hook of the system, and keeps neither as a state of its own', () => {
    expect(view).toMatch(/const \{ selected, setSelected, productName, setProductName \} = useAssemblyOfEachSystem\(system\?\.id \?\? ''/)
    expect(view).not.toMatch(/useState<ChosenPart\[\]>/)
    expect(view).not.toMatch(/\[productName, setProductName\] = useState/)
  })
})
