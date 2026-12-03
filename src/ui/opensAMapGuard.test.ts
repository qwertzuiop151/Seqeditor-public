// The sign that a button opens a construct with its maps (ui/opensAMap.ts, his wish of 01.12.2026): the stylised plasmid of the cloning modules on every button that opens a construct in a window of its own.
// The windows cannot be mounted in node tests (they reach the OVE store), so the buttons are pinned by their source; the look of the sign on the buttons is seen in the packaged build.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OPENS_A_MAP_CLASS, opensAMap } from './opensAMap'

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('the sign that a button opens a map', () => {
  it('is the plasmid that the cloning modules carry in the Tools menu, added to the class list of the button', () => {
    expect(OPENS_A_MAP_CLASS).toBe('app-icon-plasmid')
    expect(opensAMap('bp3-button bp3-small')).toBe('bp3-button bp3-small app-icon-plasmid')
    expect(src('../index.css')).toMatch(/\.app-icon-plasmid::before \{/)
    expect(src('../workspace/barItems.tsx')).toContain("'app-icon-plasmid'") // the menu rows of the cloning modules: the same sign
  })

  const BUTTONS: [file: string, buttons: string, count: number][] = [
    ['../tools/goldengate/GoldenGateView.tsx', 'Open product', 1],
    ['../tools/cloning/PlanResult.tsx', 'Open product and Open assembly map', 2],
    ['../tools/cloning/PartsColumn.tsx', 'Open in source construct', 1],
    ['../tools/codon/CodonView.tsx', 'Open as new construct', 1],
    ['../tools/random/RandomSequenceView.tsx', 'Open as new sequence', 1],
    ['../reads/FastqReadsView.tsx', 'Open as sequence', 1],
  ]
  for (const [file, buttons, count] of BUTTONS) {
    it(`${buttons}: ${count} button(s) of ${file.split('/').pop()} carry it`, () => {
      expect(src(file).match(/opensAMap\(/g)?.length).toBe(count)
    })
  }

  it('no other icon class is left on these buttons (an icon class and the sign both draw ::before): Random sequence had a document icon', () => {
    expect(src('../tools/random/RandomSequenceView.tsx')).not.toContain('bp3-icon-document-open')
  })
})
