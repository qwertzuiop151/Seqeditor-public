// Issue #219 (29.11.2026, his wish: one button next to Open product instead of a tick for every single part). The state of the button "Annotate parts" / "Annotate blocks" is made from the switches of the
// parts: all written ("on"), none ("off"), or they differ ("some", said in words and not by a colour); with no part it is the setting of the list. A click sets every part on unless all are on already.
// The words, the click and the tooltip are one definition for Custom cloning, Golden Gate and the Designer. Expectations are worked out by hand.
import { describe, expect, it } from 'vitest'
import { annotateAllAfterClick, annotateAllTooltip, annotateAllWords, annotateStateOf } from './annotateState'

describe('the state of the button', () => {
  it('is on when no part is switched off, off when every part is, some when they differ (a part switched off is true here)', () => {
    expect(annotateStateOf([false, false, false], true)).toBe('on')
    expect(annotateStateOf([true, true, true], true)).toBe('off')
    expect(annotateStateOf([false, true, false], true)).toBe('some')
    expect(annotateStateOf([true, false], false)).toBe('some')
    expect(annotateStateOf([true], true)).toBe('off')
    expect(annotateStateOf([false], false)).toBe('on')
  })

  it('is the setting of the list where the list holds no part, so that the parts added later are no surprise', () => {
    expect(annotateStateOf([], true)).toBe('on')
    expect(annotateStateOf([], false)).toBe('off')
  })

  it('the setting does not count where there are parts: the parts say', () => {
    expect(annotateStateOf([true, true], true)).toBe('off')
    expect(annotateStateOf([false, false], false)).toBe('on')
  })
})

describe('a click', () => {
  it('on "on" turns every part off, on "off" every part on, and on "some" every part on', () => {
    expect(annotateAllAfterClick('on')).toBe(false)
    expect(annotateAllAfterClick('off')).toBe(true)
    expect(annotateAllAfterClick('some')).toBe(true)
  })

  it('two clicks from "some" end where one click from "on" ends: the second one turns every part off', () => {
    let state = annotateStateOf([false, true, false], true)
    const on = annotateAllAfterClick(state)
    state = annotateStateOf([false, false, false].map(() => !on), true)
    expect(state).toBe('on')
    expect(annotateAllAfterClick(state)).toBe(false)
  })
})

describe('the words', () => {
  it('name what it is about and say the state: "Annotate parts: on", "Annotate blocks: some"', () => {
    expect(annotateAllWords('parts', 'on')).toBe('Annotate parts: on')
    expect(annotateAllWords('parts', 'off')).toBe('Annotate parts: off')
    expect(annotateAllWords('blocks', 'some')).toBe('Annotate blocks: some')
  })

  it('the tooltip is one sentence that says what the button does and what the switch of a single one is, in the noun of the window', () => {
    expect(annotateAllTooltip('parts')).toBe('Turns the feature named after each part on or off for all parts at once; parts added later follow the setting, and the switch of a single part is the exception.')
    expect(annotateAllTooltip('blocks')).toBe('Turns the feature named after each block on or off for all blocks at once; blocks added later follow the setting, and the switch of a single block is the exception.')
    for (const thing of ['parts', 'blocks'] as const) {
      const t = annotateAllTooltip(thing)
      expect(t.match(/\. /g)).toBeNull() // one sentence
      expect(t).not.toMatch(/[–—]/) // no dash
    }
  })
})
