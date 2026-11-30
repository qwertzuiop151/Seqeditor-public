// The Sequence View of the chosen pair in "Find PCR primers" is as tall as ALL its rows, so only the window around it scrolls and the view does not scroll inside
// itself (03.11.2026: the sequence window always has full height; no double scrolling). Before, 'fit' stopped at 60 % of the window
// and everything below scrolled twice. A source guard: both components reach the OVE stylesheet, which the node tests cannot load.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n') // the sources have Windows line ends
const card = read('RegionSequenceCard.tsx')
const embedded = read('../../enzymes/EmbeddedSequenceView.tsx')

describe('the Sequence View of a primer pair', () => {
  it('has no upper height limit', () => {
    expect(card).toMatch(/\n\s+fitUncapped[ \n]/)
  })

  it('is measured to the height of all its rows when it is uncapped, and keeps the 60 % limit for every other view', () => {
    expect(embedded).toMatch(/fitUncapped \? want : Math\.min\(want, Math\.round\(window\.innerHeight \* 0\.6\)\)/)
    expect(embedded).toMatch(/fitUncapped\?: boolean/)
    // the other embedded views do not ask for it: the limit keeps a long list under the view reachable
    expect(read('../silent/SilentMutationsView.tsx')).not.toMatch(/fitUncapped/)
    // the junction rows keep the limit; only the row of a part made by overlap extension, a whole product of several rows, is measured to all of them (since 30.11.2026: no double scrolling)
    expect(read('../cloning/JunctionLines.tsx')).toMatch(/fitUncapped=\{!junction\}/)
  })

  it('a height the user dragged still wins (a number is not "fit")', () => {
    // the height is held by the shared component of Suggested and Design (PairSequenceView.tsx)
    expect(read('PairSequenceView.tsx')).toMatch(/height=\{viewH \?\? 'fit'\}/)
    expect(read('RegionPrimersView.tsx')).toMatch(/<PairSequenceView /)
  })
})
