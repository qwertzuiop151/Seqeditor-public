// UI prototype R61, Custom cloning: of the buttons of the window only the ONE next required step is blue, and the blue moves with the state:
//   no part ................................ Open a construct…             (the empty window, P4)
//   one part ............................... none (the step is a right-click on a map)
//   plan, no oligo list file ............... Add oligo table… (in the row of the Oligos section)
//   plan, list files and none chosen ....... none (the line "Choose an oligo list." says what to do)
//   plan, list chosen, oligos not numbered . Number oligos
//   plan, oligos numbered .................. Add to oligo tables
//   plan, every oligo is in the list ....... Open product (the button that takes the result out)
// Copy and Open assembly map are optional and ordinary. The window cannot be mounted with a plan in the node tests (the product reaches the OVE writer): the one function that maps the step to the blue is run,
// and a source guard checks the buttons use it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { oligoStepBlue, oligoStepOf, type OligoStep } from './oligoStep'

const src = readFileSync(join(__dirname, 'PlanResult.tsx'), 'utf8').replace(/\r\n/g, '\n')

describe('which button of the oligo chain is blue at each step', () => {
  const blueOf = (step: OligoStep) => Object.entries(oligoStepBlue(step)).filter(([, on]) => on).map(([name]) => name)

  it('Number oligos, then Add to oligo tables, then Open product: one at a time', () => {
    expect(blueOf('number')).toEqual(['number'])
    expect(blueOf('add')).toEqual(['add'])
    expect(blueOf('done')).toEqual(['done'])
  })

  it('while a list has to be added or chosen none of the three is blue (the blue is on the way to the list)', () => {
    expect(blueOf('add-list')).toEqual([])
    expect(blueOf('choose-list')).toEqual([])
  })

  it('walking a plan through its states moves the blue along the chain', () => {
    const at = (over: Partial<Parameters<typeof oligoStepOf>[0]>) => blueOf(oligoStepOf({ fileLists: 1, chosen: true, newOligos: 4, unnamed: 4, unwritten: 4, ...over }))
    expect(at({ fileLists: 0, chosen: false })).toEqual([])
    expect(at({ fileLists: 2, chosen: false })).toEqual([])
    expect(at({})).toEqual(['number'])
    expect(at({ unnamed: 0 })).toEqual(['add'])
    expect(at({ unnamed: 0, unwritten: 1 })).toEqual(['add'])
    // the oligos were written into the list (by the last press): the plan still counts them as new, but the list holds them and they have their names, so the blue moves on to Open product
    expect(at({ unnamed: 0, unwritten: 0 })).toEqual(['done'])
    expect(at({ newOligos: 0, unnamed: 0, unwritten: 0 })).toEqual(['done'])
  })
})

describe('the buttons of the window', () => {
  it('Open product is blue only at the end of the chain and only while the product equals the construct (it is disabled otherwise)', () => {
    // the end of the chain is the end of the family's chain where the window is a family (27.12.: the numbering and the writing stand on the page of the family, `familyDone` says they are done)
    expect(src).toMatch(/className=\{opensAMap\(stepButton\(\(inFamily \? !!familyDone : blue\.done\) && v\.circleEqualsTarget\)\)\} disabled=\{!v\.circleEqualsTarget\} onClick=\{openProduct\}/) // the blue and the sign that it opens a map (ui/opensAMap.ts)
  })

  it('on the page of the family the same three buttons take their blue from the same step of the family, and Copy is never blue', () => {
    const page = readFileSync(join(__dirname, 'FamilyPage.tsx'), 'utf8')
    expect(page).toMatch(/className=\{stepButton\(blue\.number\)\} onClick=\{actions\.number\}/)
    expect(page).toMatch(/className=\{stepButton\(blue\.add\)\} onClick=\{actions\.add\}/)
    expect(page).toMatch(/className=\{stepButton\(false\)\} onClick=\{\(\) => void actions\.copy\(\)\}/)
    expect(page).not.toMatch(/bp3-intent-primary/)
    // a page of a construct in a family has no such buttons (they act on every member), and the chain is the one hook (useFamilyOligoActions.ts)
    expect(src).toMatch(/\{!inFamily && \(\s*<>\s*<button type="button" className=\{stepButton\(blue\.number\)\}/)
  })

  it('Number oligos and Add to oligo tables take their blue from the step; Copy and Open assembly map are never blue', () => {
    expect(src).toMatch(/className=\{stepButton\(blue\.number\)\} onClick=\{numberOligos\}/)
    expect(src).toMatch(/className=\{stepButton\(blue\.add\)\} onClick=\{addToTables\}/)
    expect(src).toMatch(/className=\{stepButton\(false\)\} onClick=\{\(\) => void copyOligos\(\)\}/)
    expect(src).toMatch(/<button type="button" className=\{opensAMap\('bp3-button bp3-small'\)\} onClick=\{openAssemblyMap\}/) // ordinary, with the sign that it opens a map
    expect(src).not.toMatch(/bp3-intent-primary/) // no literal blue left in the file: the blue comes from stepButton alone
  })
})
