// Tour prototype (08.12.2026): the tours are data, and this holds the data to the rules of the app's visible text (scientific English,
// impersonal; #40: no wall of text; #41: no dash) and to its anchors: every element a step points at must be marked in the source, or the step would
// be skipped for ever and nobody would notice.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MODULE_INFO } from '../workspace/moduleCatalog'
import { ALL_TOURS, MODULE_TOURS, WELCOME_TOUR } from './tourDefs'
import { anchorPrefixOf } from './tourFlow'

const SRC = join(__dirname, '..')
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f))
  .map((f) => readFileSync(join(SRC, f), 'utf8'))

describe('the tours', () => {
  it('have one id each, and a module tour is filed under its own id', () => {
    const ids = ALL_TOURS.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const [key, tour] of Object.entries(MODULE_TOURS)) expect(tour.id).toBe(key)
  })

  it('are there for every module that the start page lists, so that no module opens without one', () => {
    // the catalogue keys the tools as `tool:<id>`; the Designer is `design` there and `designer` here
    const tourIdOf = (key: string) => (key.startsWith('tool:') ? key.slice(5) : key === 'design' ? 'designer' : key)
    const onTheStartPage = Object.entries(MODULE_INFO).filter(([, info]) => info.tile).map(([key]) => tourIdOf(key))
    expect(onTheStartPage.length).toBeGreaterThanOrEqual(16)
    for (const id of onTheStartPage) expect(MODULE_TOURS[id], 'no tour for ' + id).toBeDefined()
  })

  it('wait for an element only where it comes after a calculation, and that element is one of their steps', () => {
    for (const t of [WELCOME_TOUR, ...Object.values(MODULE_TOURS)]) {
      if (!t.waitFor) continue
      expect(t.steps.map((s) => s.anchor), t.id).toContain(t.waitFor.anchor)
      expect(t.waitFor.upToMs, t.id).toBeGreaterThan(0)
      expect(t.waitFor.upToMs, t.id).toBeLessThanOrEqual(20000)
    }
  })

  it('hold three to six steps, so that no tour is a long march', () => {
    for (const t of ALL_TOURS) {
      expect(t.steps.length, t.id).toBeGreaterThanOrEqual(3)
      expect(t.steps.length, t.id).toBeLessThanOrEqual(6)
    }
  })

  it('say each step in a short title and one or two short sentences, impersonal and without a dash', () => {
    for (const t of ALL_TOURS) {
      for (const s of t.steps) {
        const where = t.id + ': ' + s.anchor
        expect(s.title.length, where).toBeGreaterThan(0)
        expect(s.title.length, where).toBeLessThanOrEqual(30)
        expect(s.text.length, where).toBeGreaterThan(0)
        expect(s.text.length, where).toBeLessThanOrEqual(130)
        expect(s.text, where).toMatch(/[.]$/)
        expect(`${s.title} ${s.text}`, where).not.toMatch(/\b(you|your|yours|we|our)\b/i)
        expect(`${s.title} ${s.text}`, where).not.toMatch(/[–—]/)
        expect(`${s.title} ${s.text}`, where).not.toMatch(/!/)
      }
    }
  })

  it('point at anchors named after their tour, each marked in the source with data-tour or dataTour', () => {
    for (const t of ALL_TOURS) {
      const seen = new Set<string>()
      for (const s of t.steps) {
        expect(s.anchor, s.anchor).toMatch(new RegExp('^' + anchorPrefixOf(t) + '-[a-z]+$'))
        expect(seen.has(s.anchor), 'twice: ' + s.anchor).toBe(false)
        seen.add(s.anchor)
        // the attribute with the anchor as its value, or as one branch of an expression (`data-tour={hero ? undefined : 'welcome-open'}`)
        const marker = new RegExp('(data-tour|dataTour)=("' + s.anchor + '"|\\{[^}]*[\'"]' + s.anchor + '[\'"][^}]*\\})')
        const marked = sources.some((src) => marker.test(src))
        expect(marked, 'no element marked ' + s.anchor).toBe(true)
      }
    }
  })
})
