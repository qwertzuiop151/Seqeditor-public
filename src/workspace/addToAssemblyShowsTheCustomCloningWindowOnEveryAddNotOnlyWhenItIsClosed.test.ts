// UI prototype P4b: a part added from a second construct left the Custom cloning window behind its pill: the toast said "2 parts in the assembly" and the window that shows what that means
// stayed hidden. The window is shown on every add now (opened when closed, raised when open: the tool is a singleton, and runTool raises and un-minimizes the one it has). A source guard: the Workspace is
// not mountable in the node tests. The earlier design (an open window is not raised, so that it does not cover the map the next part is taken from) is inverted here, not dropped.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')
const workspace = read('Workspace.tsx')
const handler = workspace.slice(workspace.indexOf('const onOpenCloning = () => {'), workspace.indexOf('window.addEventListener(OPEN_CUSTOM_CLONING_EVENT, onOpenCloning)'))

describe('the Custom cloning window on "Add to Custom cloning"', () => {
  it('is run on every add, whether or not it is open (the singleton tool raises the window it has)', () => {
    expect(handler).toContain("TOOL_REGISTRY.find((t) => t.id === 'custom-cloning')")
    expect(handler).toMatch(/if \(tool\) void runToolRef\.current\(tool\)/)
    expect(handler).not.toMatch(/docsRef\.current\.some/) // no longer "only if there is none"
  })

  it('the tool is a singleton, so running it again raises the open window instead of stacking another', () => {
    expect(read('../tools/cloning/customCloningTool.tsx')).toMatch(/singleton: true/)
    expect(workspace).toMatch(/if \(tool\.singleton\) \{\s*const open = docs\.find\(\(d\) => d\.kind === tool\.resultKind\)\s*if \(open\) \{\s*if \(open\.minimized\) patch\(open\.id, \{ minimized: false \}\)\s*focus\(open\.id\)/)
  })

  it('the add still asks on EVERY add (the event is sent after each part)', () => {
    expect(read('../tools/cloning/addToAssembly.ts')).toMatch(/window\.dispatchEvent\(new Event\(OPEN_CUSTOM_CLONING_EVENT\)\)/)
  })
})
