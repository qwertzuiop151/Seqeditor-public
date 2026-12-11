// The PCR check of a plan (30.11.2026: the result belongs to the window it was asked in, so it is reached by scrolling and not by changing the window): the result of the PCR is appended below the PCRs table, in
// the window of the plan, as a section of its own with the title the window used to carry; the PCR window stays one click away. The result is the component of the PCR window (PcrResultPanel), asked as that window
// asks by default. The expected size is counted by hand from the template written here: a forward primer over bases 200 to 221 and a reverse primer over 500 to 521 of a template of 900 bases make a product of
// 322 bases (200 up to and including 521).
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../../workspace/headlessDomForComponentTests'
import { click, dom, everyNode, pageText, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { revComp } from '../../util/dna'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import PcrCheckSection from './PcrCheckSection'

const template = randomDna(900, 5, ALL_SITES)
const primers = [
  { name: 'Primer 3', sequence: template.slice(200, 222) },
  { name: 'Primer 4', sequence: revComp(template.slice(500, 522)) },
]

describe('the PCR check appended to the plan', () => {
  let mounted: { unmount: () => Promise<void> } | null = null
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.restoreAllMocks()
  })
  const buttons = (): ShimNode[] => everyNode(dom.document.body).filter((n) => n.tagName === 'BUTTON')
  const show = async (onClose = () => undefined, onOpenWindow = () => undefined) => {
    mounted = await mount(createElement(PcrCheckSection, { title: 'PCR check: Insert', sequence: template, circular: true, primers, onClose, onOpenWindow }))
  }

  it('shows the title of the PCR and its result in the window: the product of the pair, 322 bases', async () => {
    await show()
    const text = pageText()
    expect(text).toContain('PCR check: Insert')
    expect(text).toContain('322')
    expect(text).toContain('Primer 3')
    expect(text).toContain('Primer 4')
  })

  it('has two buttons: "Open in PCR window" asks for the PCR window, and the cross closes the section; nothing opens by itself', async () => {
    const onClose = vi.fn()
    const onOpenWindow = vi.fn()
    await show(onClose, onOpenWindow)
    const named = (label: string) => buttons().find((b) => b.textContent.trim() === label)!
    expect(onOpenWindow).not.toHaveBeenCalled()
    await click(named('Open in PCR window'))
    expect(onOpenWindow).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    await click(named('×'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('the table of the PCRs appends it and opens no window: the button asks for a section, the window is asked for only by the button of the section', () => {
    const result = readFileSync(new URL('./PlanResult.tsx', import.meta.url), 'utf8')
    // the button "PCR check" of a row of the table of the PCRs (PcrSection.tsx) asks for the check of its PCR, and the window appends it (once per PCR) ...
    expect(result).toMatch(/onCheck=\{\(i\) => setChecks\(\(c\) => \(c\.includes\(i\) \? c : \[\.\.\.c, i\]\)\)\}/)
    const section = readFileSync(new URL('./PcrSection.tsx', import.meta.url), 'utf8')
    expect(section).toMatch(/onClick=\{\(\) => onCheck\(r\.index\)\}/)
    // ... and the PCR window is opened from one place only: the button of the appended section
    expect(result.match(/openToolResult\(/g)).toHaveLength(1)
    expect(result).toMatch(/onOpenWindow=\{\(\) => openPcrWindow\(a\)\}/)
    // a plan that is made anew has other PCRs: the sections go
    // (by what the PCRs make, not by the names of their oligos: the rename of an oligo leaves the sections open)
    expect(result).toMatch(/useEffect\(\(\) => setChecks\(\[\]\), \[pcrKey\]\)/)
    expect(result).toMatch(/plan\.amplicons\.map\(\(a\) => `\$\{a\.moleculeId\}:\$\{a\.sequence\}`\)/)
  })
})
