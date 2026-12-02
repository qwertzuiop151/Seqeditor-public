// Choosing a part ends that search: the field is emptied (so the filter on both sides is gone) and takes
// the focus back. A source guard: the window cannot be mounted in the node test environment.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')
const start = src.indexOf('const add = (id: string) => {')
const add = src.slice(start, src.indexOf('}', src.indexOf('searchRef.current?.focus()', start)) + 1)

describe('adding a part from the golden gate window', () => {
  it('empties the search (typed text and its debounced copy) and refocuses the field', () => {
    expect(start).toBeGreaterThan(0)
    expect(add).toContain("setQuery('')")
    expect(add).toContain("setDebounced('')")
    expect(add).toContain('searchRef.current?.focus()')
  })

  it('takes the debounced copy of the text from the one debounce hook, with no timer of its own', () => {
    expect(src).toMatch(/const \[debounced, setDebounced\] = useDebouncedValue\(query, 120\)/)
    expect(src).not.toMatch(/setTimeout\(/)
  })

  it('every way of adding a part goes through that one function', () => {
    expect(src).not.toMatch(/setSelected\(\(s\) => \[\.\.\.s/)
    expect(src.match(/setSelected\(/g)!.length).toBe(7) // add, remove, clear, the switch "Annotate part" of a chosen part, the button "Annotate parts" of all of them (revised 29.11.2026), the stock of a plasmid and the backbone (revised 02.12.2026)
  })
})
