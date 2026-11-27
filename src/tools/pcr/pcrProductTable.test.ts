// The products table of a PCR result: size large and bold, then the primer pair; the 3' positions are NOT repeated per product (the binding sites table states them).
// 03.11.2026: Size and Primer pair larger and bolder, Size above all, also in the original PCR check. The table lives in ONE
// component, PcrResultPanel, used by the PCR check and by Find PCR primers, so one change reaches both. A source guard: the component imports the gel, which the node
// tests do not render.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8').replace(/\r\n/g, '\n') // the sources have Windows line ends
const panel = read('PcrResultPanel.tsx')

describe('the products table', () => {
  it('has two columns, Size and Primer pair', () => {
    expect(panel).toMatch(/<th style=\{th\}>Size \(bp\)<\/th><th style=\{th\}>Primer pair<\/th><\/tr>/)
  })

  it('does not repeat the 3′ positions per product (inverted: the columns Forward 3′ / Reverse 3′ are gone)', () => {
    expect(panel).not.toMatch(/Forward 3′/)
    expect(panel).not.toMatch(/Reverse 3′/)
    expect(panel).not.toMatch(/fwdSite\.pos3/)
    expect(panel).not.toMatch(/revSite\.pos3/)
    // they stay where they are stated once: the binding sites
    expect(panel).toMatch(/<th style=\{th\}>3′ positions<\/th>/)
  })

  it('sets the size large and bold, the primer pair larger and bold, and the size above the pair', () => {
    const size = /const productSize: CSSProperties = \{ fontSize: (\d+), fontWeight: (\d+)/.exec(panel)
    const pair = /const productPair: CSSProperties = \{ fontSize: (\d+), fontWeight: (\d+)/.exec(panel)
    expect(size && pair).toBeTruthy()
    const [sizePx, sizeWeight, pairPx, pairWeight] = [Number(size![1]), Number(size![2]), Number(pair![1]), Number(pair![2])]
    expect(sizeWeight).toBeGreaterThanOrEqual(700)
    expect(pairWeight).toBeGreaterThanOrEqual(600)
    expect(sizePx).toBeGreaterThan(pairPx) // the size is the figure that is read first
    expect(pairPx).toBeGreaterThan(13) // the table's own text size
    expect(panel).toMatch(/\{\{ \.\.\.td, \.\.\.productSize \}\}>\{a\.length\}/)
    expect(panel).toMatch(/\{\{ \.\.\.td, \.\.\.productPair \}\}>\{a\.fwdPrimer\} \+ \{a\.revPrimer\}/)
  })

  it('is the one table both views of the PCR window show', () => {
    expect(read('PcrView.tsx')).toMatch(/<PcrResultPanel /)
    expect(read('RegionPrimersView.tsx')).toMatch(/<PcrResultPanel /)
    expect(read('RegionDesignView.tsx')).toMatch(/<PcrResultPanel /)
  })
})
