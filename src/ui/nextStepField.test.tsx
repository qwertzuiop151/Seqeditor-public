// UI prototype 5 (28.11.2026), on a 4K screen at 175 % the 1 px blue frame read as a hairline. ONE
// definition of the input field that is the next step, used by the start screen's name field, the bar's open field and the Search library query.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextFieldGo, nextFieldClass } from './nextStepField'

const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8')
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

describe('the input field that is the next step', () => {
  it('the wrapper class says whether typing is the next step', () => {
    expect(nextFieldClass(true)).toBe('app-next-field is-next')
    expect(nextFieldClass(false)).toBe('app-next-field')
  })
  it('the attached verb is blue only while the field is the next step', () => {
    expect(renderToStaticMarkup(<NextFieldGo label="Open" isNext onClick={() => {}} />)).toMatch(/class="bp3-button bp3-intent-primary app-next-field__go"[^>]*>Open</)
    expect(renderToStaticMarkup(<NextFieldGo label="Open" isNext={false} onClick={() => {}} />)).toMatch(/class="bp3-button app-next-field__go"[^>]*>Open</)
  })
  it('the look: 3 px blue frame with a glow, bright placeholder, blue glyph; it outranks the one-look field rule', () => {
    const start = css.indexOf('THE INPUT FIELD THAT IS THE NEXT STEP')
    const block = css.slice(start, css.indexOf('EVERY BUTTON HAS ONE LOOK', start))
    expect(block).toMatch(/border: 3px solid #2d72d2 !important;/)
    expect(block).toMatch(/box-shadow: 0 0 0 3px rgba\(45, 114, 210, 0\.22\), 0 0 16px/)
    expect(block).toMatch(/::placeholder \{\s*color: #c3d3e6 !important;/)
    expect(block).toMatch(/\.app-next-field__glyph::before \{\s*color: #48aff0 !important;/)
    // the selector repeats the one-look rule's :not chain (higher specificity), as the aria-invalid rule does
    expect(block).toContain(".bp3-dark .app-next-field.is-next > input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='file']):not([type='color']):not([type='hidden']):not(.field-bare):not(.app-quickopen__heroinput):not(.bp3-input-ghost)")
  })
  it('is used by the three fields, each with its verb', () => {
    const qo = read('workspace/QuickOpen.tsx')
    expect(qo).toContain('nextFieldClass(isNext)')
    expect(qo).toContain('label="Open"')
    expect(read('workspace/TopBar.tsx')).toContain('<QuickOpen variant="bar" nextStep={!props.constructId && !!props.focusedId} />')
    const lib = read('search/LibrarySearchView.tsx')
    expect(lib).toContain("nextFieldClass(folders.length > 0 && text === '')")
    expect(lib).toContain('label="Search"')
  })
})
