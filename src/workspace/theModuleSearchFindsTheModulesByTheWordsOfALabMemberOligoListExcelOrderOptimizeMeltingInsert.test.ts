// UI prototype P9: a first-time user looks for a module by what he wants done, in his own words, and the search found nothing for "oligo list" (the very words of the trigger),
// "excel", "order", "optimize", "insert", "melting". The keywords of the four modules were extended. The test reads the keywords from the source of each module (the tool files reach the OVE store, which
// the node tests cannot load) and runs the real search (`filterBarItems`) over them: a word is found where it should be, and the words that always worked still are.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { filterBarItems } from './barItemSearch'
import type { BarItem } from './barItems'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')
/** The strings of the first literal list of single-quoted strings after `after` in a source text: `keywords: [ ... ]` of a tool, or the array argument of a bar item. */
const keywordsIn = (src: string, after = '', list = /keywords: \[([^\]]*)\]/): string[] => {
  const from = after ? src.indexOf(after) : 0
  if (from < 0) throw new Error(`no ${after} in the source`)
  const m = list.exec(src.slice(from))
  if (!m) throw new Error('no keywords in the source')
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}
const item = (id: string, label: string, title: string, keywords: string[]) => ({ id, label, title, keywords }) as unknown as BarItem

const items = [
  item('annotate-primers', 'Annotate primers', 'Annotate primers from an oligo table (.xlsx, .csv)', keywordsIn(read('barItems.tsx'), '(c) => c.openAnnotatePrimers(),', /\[([^\]]*)\]/)),
  item('tool:pcr', 'PCR', 'PCR', keywordsIn(read('../tools/pcr/pcrTool.tsx'))),
  item('tool:codon', 'Codon optimization', 'Codon optimization', keywordsIn(read('../tools/codon/codonTool.tsx'))),
  item('tool:custom-cloning', 'Custom cloning', 'Custom cloning', keywordsIn(read('../tools/cloning/customCloningTool.tsx'))),
]
const found = (query: string) => filterBarItems(items, query).map((h) => h.item.id)

describe('the words a lab member looks for a module by', () => {
  it('"oligo table", its older name "oligo list" and "excel" find the three modules that read an oligo table', () => {
    for (const q of ['oligo table', 'oligo list', 'excel']) expect(found(q).sort(), q).toEqual(['annotate-primers', 'tool:custom-cloning', 'tool:pcr'])
  })

  it('"order primers" finds PCR (new primers to order) and Custom cloning (the oligos of a plan)', () => {
    expect(found('order primers').sort()).toEqual(['tool:custom-cloning', 'tool:pcr'])
  })

  it('"optimize" finds the codon module, and "melting temperature" PCR, and "insert" Custom cloning', () => {
    expect(found('optimize')).toEqual(['tool:codon'])
    expect(found('melting temperature')).toEqual(['tool:pcr'])
    expect(found('insert')).toEqual(['tool:custom-cloning'])
  })

  it('the words that found them before still do', () => {
    expect(found('oligo')).toContain('annotate-primers')
    expect(found('primer')).toContain('tool:pcr')
    expect(found('xlsx')).toEqual(['annotate-primers'])
    expect(found('gibson')).toEqual(['tool:custom-cloning'])
    expect(found('design primers')).toContain('tool:pcr') // Custom cloning has both words as keywords too
    expect(found('codon')).toEqual(['tool:codon'])
  })
})
