// UI prototype P4b: a part added from a second construct left the Custom cloning window behind its pill: the toast said "2 parts in the assembly" and the window that shows what that means
// stayed hidden. The window is shown on every add now (opened when closed, raised and un-minimized when open). A source guard: the Workspace is not mountable in the node tests. The earlier design (an open
// window is not raised, so that it does not cover the map the next part is taken from) is inverted here, not dropped. Since issue #242 the tool is no singleton (several windows can be open,
// each with a list of its own) and the add says WHICH list it went to: the window that holds that list is raised, and a new window is opened only where none holds it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')
const workspace = read('Workspace.tsx')
const handler = workspace.slice(workspace.indexOf('const onOpenCloning = (e: Event) => {'), workspace.indexOf('window.addEventListener(OPEN_CUSTOM_CLONING_EVENT, onOpenCloning)'))

describe('the Custom cloning window on "Add to Custom cloning"', () => {
  it('raises and un-minimizes the window that holds the list the part went to, on every add, and opens one only where none holds it', () => {
    expect(handler).toContain("d.kind === 'custom-cloning' && !!list && windowListOf(toolPayloads.current[d.id]) === list")
    expect(handler).toMatch(/if \(held\.minimized\) windowOpsRef\.current\.patch\(held\.id, \{ minimized: false \}\)\s*windowOpsRef\.current\.focus\(held\.id\)\s*return/)
    expect(handler).toContain("TOOL_REGISTRY.find((t) => t.id === 'custom-cloning')")
    expect(handler).toMatch(/if \(tool\) void runToolRef\.current\(tool\)/)
    expect(handler).not.toMatch(/docsRef\.current\.some/) // no longer "only if there is none"
  })

  it('the tool is no singleton (several windows, each with its own list), and a tool that is none opens a window of its own on every run, with a title that no other window of the kind has', () => {
    expect(read('../tools/cloning/customCloningTool.tsx')).not.toMatch(/singleton: true/)
    expect(read('../tools/goldengate/goldenGateTool.tsx')).not.toMatch(/singleton: true/)
    expect(workspace).toMatch(/openToolWindow\(tool\.resultKind, res\.payload, tool\.singleton \? res\.title : freshTitleOf\(tool\.resultKind, res\.title\)\)/)
    // a singleton still raises its window instead of opening another (the library search, the random sequence)
    expect(workspace).toMatch(/if \(tool\.singleton\) \{\s*const open = docs\.find\(\(d\) => d\.kind === tool\.resultKind\)\s*if \(open\) \{\s*if \(open\.minimized\) patch\(open\.id, \{ minimized: false \}\)\s*focus\(open\.id\)/)
  })

  it('the add still asks on EVERY add (the event is sent after each part) and carries the list it went to', () => {
    expect(read('../tools/cloning/addToAssembly.ts')).toMatch(/window\.dispatchEvent\(new CustomEvent\(OPEN_CUSTOM_CLONING_EVENT, \{ detail: \{ list: target \} \}\)\)/)
    expect(read('../designer/designToAssembly.ts')).toMatch(/window\.dispatchEvent\(new CustomEvent\(OPEN_CUSTOM_CLONING_EVENT, \{ detail: \{ list: target \} \}\)\)/)
  })
})
