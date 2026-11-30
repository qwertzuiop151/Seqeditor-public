// UI prototype D1 (28.11.2026): a window without enzymes offers the set chosen last as one click, never applies it by itself.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import WindowTabRowActions, { lastSetLabel } from './WindowTabRowActions'

const last = [{ value: 'bamhi', label: 'BamHI' }, { value: 'xhoi', label: 'XhoI' }]

describe('Apply last set (D1)', () => {
  it('names up to three entries, else counts them', () => {
    expect(lastSetLabel(last)).toBe('BamHI, XhoI')
    expect(lastSetLabel([...last, ...last])).toBe('4 entries')
  })
  it('is offered beside Choose enzymes while the window has none', () => {
    const html = renderToStaticMarkup(<WindowTabRowActions findOpen={false} onFind={() => {}} noEnzymes onChooseEnzymes={() => {}} lastSet={last} onApplyLastSet={() => {}} />)
    expect(html).toContain('Apply last set (BamHI, XhoI)')
  })
  it('is not offered once the window has enzymes, nor when nothing was ever chosen', () => {
    expect(renderToStaticMarkup(<WindowTabRowActions findOpen={false} onFind={() => {}} noEnzymes={false} onChooseEnzymes={() => {}} lastSet={last} onApplyLastSet={() => {}} />)).not.toContain('Apply last set')
    expect(renderToStaticMarkup(<WindowTabRowActions findOpen={false} onFind={() => {}} noEnzymes onChooseEnzymes={() => {}} lastSet={null} onApplyLastSet={() => {}} />)).not.toContain('Apply last set')
  })
  it('a new window is still seeded empty (FB-32): the seed reads only the construct\'s own memory', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'enzymes', 'enzymeFilterController.ts'), 'utf8')
    const seed = src.slice(src.indexOf('export function seedFilterForEditor'), src.indexOf('export function seedFilterForEditor') + 400)
    expect(seed).not.toContain('lastChosenSelection')
  })
})
