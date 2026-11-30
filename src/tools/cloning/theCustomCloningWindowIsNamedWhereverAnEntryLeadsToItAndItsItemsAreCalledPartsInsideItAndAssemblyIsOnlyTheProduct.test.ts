// One name for the Custom cloning window (29.11.2026: the module is called "Custom cloning", the right-click entry said "Add to assembly", and a reader cannot know that this is that window).
// The rule: OUTSIDE the window an entry, a tooltip, a toast or a question always names it ("Add to Custom cloning"); INSIDE the window the items are "parts" ("Remove X from the parts?", "Clear parts");
// "assembly" stays only for the PRODUCT ("Assembly of N parts", the note of a part in the product file, the assembly map, the method wording "Gibson assembly") and for the Golden Gate module's own name.
// The inventory was made from the code, every file of src that is not a test: the phrases below are the ones that said "assembly" for the window or its list, and none is left outside Golden Gate.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADD_TO_BLOCK_LABEL, ADD_TO_CUSTOM_CLONING_LABEL, addToCustomCloningLabel } from '../../designer/designBlockMenu'
import { SEND_TOOLTIP } from '../../designer/designToAssembly'

const SRC = join(__dirname, '..', '..')
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))
const sources = walk(SRC)
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => ({ file: relative(SRC, f).replace(/\\/g, '/'), text: readFileSync(f, 'utf8').replace(/\r\n/g, '\n') }))
// what the user reads is not in a comment: a line that is only a comment is left out
const visible = sources.map((s) => ({ ...s, text: s.text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n') }))
const outsideGoldenGate = visible.filter((s) => !s.file.startsWith('tools/goldengate/'))

describe('the entries that lead to Custom cloning name it', () => {
  it('the right-click entry is "Add to Custom cloning", and the entries of the Designer name the Designer', () => {
    expect(ADD_TO_CUSTOM_CLONING_LABEL).toBe('Add to Custom cloning')
    expect(ADD_TO_BLOCK_LABEL).toBe('Add to Designer block')
    expect(addToCustomCloningLabel()).toBe('Add to Custom cloning')
  })

  it('no string of the app outside Golden Gate says "Add to assembly", "in the assembly", "from the assembly", "Clear assembly" or "parts of the assembly"', () => {
    for (const phrase of ['Add to assembly', 'in the assembly', 'from the assembly', 'Clear assembly', 'parts of the assembly', 'assembled construct', 'Add to design block']) {
      const at = outsideGoldenGate.filter((s) => s.text.includes(phrase)).map((s) => s.file)
      expect(at, `"${phrase}"`).toEqual([])
    }
  })

  it('the hand-over of the Designer names the window in its tooltip, its toast and its question', () => {
    expect(SEND_TOOLTIP).toContain('Custom cloning')
    const designer = visible.find((s) => s.file === 'designer/designToAssembly.ts')!.text
    expect(designer).toContain('sent to Custom cloning as its parts.')
    expect(visible.find((s) => s.file === 'designer/DesignEditor.tsx')!.text).toContain('Custom cloning holds {held} part')
  })
})

describe('inside the window the items are parts', () => {
  const column = visible.find((s) => s.file === 'tools/cloning/PartsColumn.tsx')!.text
  it('asks "Remove X from the parts?" and "Remove all N parts?" under "Clear parts"', () => {
    expect(column).toContain('message: `Remove ${p.name} from the parts?`')
    expect(column).toContain("title: 'Clear parts', message: `Remove all ${parts.length} parts?`")
  })
  it('the empty window and the one-part window name the entry by its new name', () => {
    const empty = visible.find((s) => s.file === 'tools/cloning/PartsEmptyState.tsx')!.text
    expect(empty).toContain('choose Add to Custom cloning.')
    expect(empty).toContain('add another with Add to Custom cloning in the right-click menu')
  })
  it('the toast after an add names the window and counts the parts', () => {
    expect(visible.find((s) => s.file === 'tools/cloning/addToAssembly.ts')!.text).toContain('added to Custom cloning: ${count} part${count === 1 ? \'\' : \'s\'}.')
  })
})

describe('"assembly" stays where it names the product or the Golden Gate module', () => {
  it('the default name of a product, the note of a part in the product file and the assembly map keep the word', () => {
    expect(visible.find((s) => s.file === 'tools/cloning/cloningViewModel.ts')!.text).toContain('`Assembly of ${partCount} parts`')
    expect(visible.find((s) => s.file === 'tools/cloning/cloningProduct.ts')!.text).toContain('of the assembly, ${length} bp')
    expect(visible.find((s) => s.file === 'tools/cloning/PlanResult.tsx')!.text).toContain('Open assembly map')
  })
})
