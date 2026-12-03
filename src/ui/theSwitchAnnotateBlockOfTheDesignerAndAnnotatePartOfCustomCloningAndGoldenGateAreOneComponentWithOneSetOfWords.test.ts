// Issue #219 (29.11.2026): a block of a design, a part of Custom cloning and a part of Golden Gate each have the switch "whether the finished construct gets a feature named after it". They are ONE component
// (src/ui/AnnotateSwitch.tsx, a project rule), so the three read as one choice: the same checkbox, the same words, only the noun differs. A source guard: the three windows reach the OVE store or are too large to mount.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING, ANNOTATE_PART_TOOLTIP_GOLDEN_GATE, annotateSwitchWords } from './AnnotateSwitch'

const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n')
const designer = read('designer/DesignEditor.tsx')
const customCloning = read('tools/cloning/PartsColumn.tsx')
const goldenGate = read('tools/goldengate/GoldenGateView.tsx')
// the switch of a part of Golden Gate stands in the box beside its segment of the ring (RingStage.tsx)
const goldenGateRing = read('tools/goldengate/RingStage.tsx')

describe('the words', () => {
  it('are "Annotate block" for a block and "Annotate part" for a part, written once', () => {
    expect(annotateSwitchWords('block')).toBe('Annotate block')
    expect(annotateSwitchWords('part')).toBe('Annotate part')
    // the words are in the component only: what the windows say of themselves outside comments carries neither
    const withoutComments = (src: string) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '')
    for (const src of [designer, customCloning, goldenGate].map(withoutComments)) {
      expect(src).not.toContain('Annotate block')
      expect(src).not.toContain('Annotate part')
    }
  })

  it('the tooltips of the two parts say the same thing in the words of their window (the product, the finished construct)', () => {
    expect(ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING).toBe('Writes this part as a feature named after it into the finished construct. Off where the part already carries its own annotation.')
    expect(ANNOTATE_PART_TOOLTIP_GOLDEN_GATE).toBe('Writes this part as a feature named after its plasmid into the product. Off where the plasmid already carries its own annotation.')
  })
})

describe('the three windows', () => {
  it('draw the switch with the one component, the Designer for a block and the other two for a part', () => {
    expect(designer).toMatch(/<AnnotateSwitch thing="block" checked=\{!box\.unmarked\}/)
    expect(customCloning).toMatch(/<AnnotateSwitch thing="part" checked=\{!part\.unmarked\} onChange=\{\(on\) => setAssemblyPartUnmarked\(part\.id, !on\)\}/)
    expect(goldenGateRing).toMatch(/<AnnotateSwitch thing="part" checked=\{annotated\} onChange=\{onAnnotate\}/)
    // no checkbox of their own beside it
    expect(designer).not.toMatch(/<input type="checkbox"/)
  })

  it('Golden Gate hands the parts that are switched off to the product, and keeps the choice with the chosen part', () => {
    expect(goldenGate).toContain('productOf(state.ring, label, name, unmarkedIds)')
    expect(goldenGate).toContain('unmarkedIdsOfChosen(selected, recordFolders)')
    expect(goldenGate).toContain('annotated={(id) => !unmarkedIds.has(id)}')
    expect(goldenGate).toContain('withMarkingOf(cur, id, recordFolders, !on)')
  })
})
