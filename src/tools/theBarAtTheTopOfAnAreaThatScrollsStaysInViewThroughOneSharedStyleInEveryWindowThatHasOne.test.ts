// A bar at the top of an area that scrolls stays in view while the content scrolls under it (30.11.2026): the verdict of a result with the buttons that carry it out of the window, a heading with its actions,
// the title strip of a window that scrolls as a whole. ONE definition (toolWindowStyles.ts toolStickyBar), applied to the bar at its place; a bar OUTSIDE the scrolling area (toolHeader) is fixed already.
// A source guard: the views reach css that the node tests cannot load. The behaviour itself (the bar at the top of the scrolling element after the scroll, covering what passes under it, unchanged at rest)
// is measured in the packaged build by dev/harness/ui-review-top-bars-stay-in-view-while-the-body-scrolls-packaged-build.mjs.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHROME_BG } from '../ui/chromeColors'
import { TOOL_BODY_PADDING, toolBody, toolStickyBar, toolStickyFooter } from './toolWindowStyles'

const read = (file: string): string => readFileSync(join(__dirname, file), 'utf8').replace(/\r\n/g, '\n')

describe('the one definition of a bar that stays in view', () => {
  it('is sticky at the top of its scrolling element, above the content, on the surface it stands on', () => {
    expect(toolStickyBar()).toEqual({ position: 'sticky', top: 0, zIndex: 5, background: CHROME_BG })
    expect(toolStickyBar('#161a21')).toMatchObject({ position: 'sticky', top: 0, background: '#161a21' })
  })

  // Measured in the packaged build on the Digest window (30.11.2026): a sticky bar that is the direct child of a scrolling element with padding stops that far BELOW its top edge (12 px of content showed above the
  // bar), so a bar in `toolBody` is pulled up by the padding of the body.
  it('is pulled up by the padding of the scrolling element it stands in, so that it stops at the top edge of that element', () => {
    expect(TOOL_BODY_PADDING).toBe(toolBody.padding)
    expect(toolStickyBar(CHROME_BG, TOOL_BODY_PADDING).top).toBe(-TOOL_BODY_PADDING)
  })

  // The action row at the END of an area that scrolls stays at the bottom edge in the same way (30.11.2026, his words by voice on the buttons at the bottom of the Codon window: "das sollte ein generelles Designprinzip werden").
  it('the action row at the end of an area is sticky at the bottom edge, on the surface it stands on, pushed out by the padding of its element', () => {
    expect(toolStickyFooter()).toEqual({ position: 'sticky', bottom: 0, zIndex: 5, background: CHROME_BG })
    expect(toolStickyFooter(CHROME_BG, TOOL_BODY_PADDING).bottom).toBe(-TOOL_BODY_PADDING)
  })
})

describe('the bars of the windows', () => {
  // [file, a line of the bar, what must stand on that line or on the line before it]
  const bars: [string, string, RegExp][] = [
    ['cloning/PlanResult.tsx', 'the verdict and the buttons that carry the product out of the window (Custom cloning)', /\.\.\.toolStickyBar\(\) \}\}>\n\s*<span className=\{`bp3-icon bp3-icon-\$\{v\.circleEqualsTarget/],
    ['cloning/PartsColumn.tsx', 'the heading of the list of parts with its total and "Clear" (Custom cloning)', /\.\.\.toolStickyBar\(\) \}\}>\n\s*<span style=\{\{ fontWeight: 600 \}\}>Parts<\/span>/],
    ['goldengate/GoldenGateView.tsx', 'the title row of the assembly with the name and "Open product" (Golden Gate)', /\.\.\.toolStickyBar\(\) \}\}>\n\s*<strong>Assembly<\/strong>/],
    ['digest/OptimalDigestBody.tsx', 'the line above the gel with "Show all" and "Open in Manual" (Digest)', /const gelHead: CSSProperties = \{[^}]*\.\.\.toolStickyBar\(CHROME_BG, TOOL_BODY_PADDING\) \}/],
    ['silent/SilentMutationsView.tsx', 'the settings of the window: the box with the reading frame, the sites or the target GC (Silent mutations)', /<div style=\{\{ \.\.\.toolStickyBar\(CHROME_BG, TOOL_BODY_PADDING\), display: 'flex', flexDirection: 'column', gap: 12 \}\}>\n\s*<div style=\{\{ \.\.\.frameBox/],
    ['digest/ComparatorResults.tsx', 'the heading of the gel with "Open in Manual" in the comparison of several plasmids (Digest), in the body and not in the section of the gel', /<div style=\{\{ \.\.\.toolStickyBar\(CHROME_BG, TOOL_BODY_PADDING\), (?:minHeight: \d+, )?marginBottom: -18 \}\}>\n\s*<h4 style=\{\{ \.\.\.h4, display: 'flex', alignItems: 'center', gap: 10 \}\}>\n\s*Gel /],
    ['random/RandomSequenceView.tsx', 'the settings row: length and GC content (Random sequence)', /<div style=\{\{ \.\.\.controls, \.\.\.toolStickyBar\(CHROME_BG, TOOL_BODY_PADDING\) \}\}( data-tour="[a-z-]+")?>/],
    ['codon/CodonView.tsx', 'the action row at the end of the result with "Open as new construct" (Codon optimization)', /\.\.\.toolStickyFooter\(CHROME_BG, TOOL_BODY_PADDING\) \}\}>\n\s*\{\/\* The result is on screen at once/],
    ['silent/SilentMutationsView.tsx', 'the apply row of a site (Silent mutations)', /\{goal !== 'gc' && \(\n\s*<div style=\{\{ display: 'flex', alignItems: 'center', gap: 10, \.\.\.toolStickyFooter\(CHROME_BG, TOOL_BODY_PADDING\) \}\}>/],
    ['silent/SilentMutationsView.tsx', 'the apply row of the GC adjustment (Silent mutations)', /\{goal === 'gc' && \(\n\s*<div style=\{\{ display: 'flex', alignItems: 'center', gap: 10, \.\.\.toolStickyFooter\(CHROME_BG, TOOL_BODY_PADDING\) \}\}>/],
    ['gc/GcProfileView.tsx', 'the title strip with the window sizes and the figures (GC profile)', /<div style=\{toolStickyBar\(PROFILE_SURFACE\)\}>\n\s*<div style=\{headerStyle\}>/],
    ['structure/StructureProfileView.tsx', 'the title strip with the molecule, the window sizes and the figures (Local structure)', /<div style=\{toolStickyBar\(PROFILE_SURFACE\)\}>\n\s*<div style=\{headerStyle\}>/],
  ]
  for (const [file, what, pattern] of bars) {
    it(`${what} is made with toolStickyBar`, () => {
      expect(read(file)).toMatch(pattern)
    })
  }

  it('the two windows that scroll as a whole stand on the surface the bar is given (one definition of that colour, in the chart they share)', () => {
    expect(read('profile/WindowProfileChart.tsx')).toMatch(/export const PROFILE_SURFACE = '#161a21'/)
    for (const file of ['gc/GcProfileView.tsx', 'structure/StructureProfileView.tsx']) {
      const src = read(file)
      expect(src, file).toMatch(/background: PROFILE_SURFACE \}/)
      expect(src, file).not.toMatch(/#161a21/)
    }
  })
})
