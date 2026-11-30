// UI prototype R61 over the combined branch: blue is the ONE next required step of a window, so the chosen option of a row of choices is the pressed segment button
// (src/ui/segmentButton.ts), never blue. The primers and cloning windows kept the chosen option blue in their own prototype; with the general prototype's segment buttons merged in, a
// window would have shown two blues (the chosen option and the next step). Source guards: the windows reach the OVE store, which the node tests cannot load.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')

describe('the choices of the PCR and Custom cloning windows', () => {
  it('PCR: Suggested | Manual | Design are segment buttons, and the window holds no literal blue (its blue comes from the helpers of the next step)', () => {
    const pcr = read('pcr/PcrWorkbenchView.tsx')
    for (const id of ['suggested', 'manual', 'design']) expect(pcr).toContain(`className={segmentButtonClass(source === '${id}')}`)
    expect(pcr).not.toMatch(/bp3-intent-primary/)
  })

  it('Custom cloning: the cloning method and the list tiles are segment buttons, no literal blue is left in either file', () => {
    const view = read('cloning/CloningView.tsx')
    expect(view).toContain('className={segmentButtonClass(chemistry === m.id)}')
    expect(view).not.toMatch(/bp3-intent-primary/)
    const tiles = read('cloning/OligoListChooser.tsx')
    expect(tiles).toContain('className={segmentButtonClass(on)}')
    expect(tiles).not.toMatch(/bp3-intent-primary/)
  })

  it('the topology toggle both windows share is a segment button pair too', () => {
    const toggle = read('TopologyToggle.tsx')
    expect(toggle).toContain('segmentButtonClass(circular)')
    expect(toggle).toContain('segmentButtonClass(!circular)')
  })
})
