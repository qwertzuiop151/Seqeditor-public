// A project rule: where the next step is a field, that field carries the emphasis of the next step (ui/nextStepField.tsx). In the Golden Gate window, once the folder is read, the next step is to choose the first part,
// and the way in is the search field above the list. The window cannot be mounted in this run (it holds the folder set and the library index), so the rule that decides the emphasis is one pure function the
// window calls, and what is pinned here is that rule: the field is the next step until a part is chosen, not while text is typed (the list beside it is the step then), and not once the assembly has parts (the next
// step is a chip that fills a gap, then Open product).
import { describe, expect, it } from 'vitest'
import { searchIsTheNextStep } from './assemblyState'

describe('the search field of the Golden Gate window', () => {
  it('is the next step with no part chosen and nothing typed', () => {
    expect(searchIsTheNextStep(0, '')).toBe(true)
  })

  it('is not while text is typed: the list the text narrows is the step then', () => {
    expect(searchIsTheNextStep(0, 'p')).toBe(false)
    expect(searchIsTheNextStep(0, ' ')).toBe(false) // a space is typed text, whatever the list does with it
  })

  it('is not once a part is chosen, however many, and whatever is typed', () => {
    expect(searchIsTheNextStep(1, '')).toBe(false)
    expect(searchIsTheNextStep(4, '')).toBe(false)
    expect(searchIsTheNextStep(2, 'pro')).toBe(false)
  })
})
