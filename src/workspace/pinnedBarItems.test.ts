// The pin store of the top bar. Since 2026-11-19 every bar item is a MODULE and the whole middle of the bar is the
// user's: Enzymes is a module like any other, View / Translation / Font size are the display options behind the gear,
// and Undo / Redo / Help are no bar items any more.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolvePinned, togglePinned } from './pinnedBarItems'
import { DEFAULT_PINNED_IDS } from './moduleCatalog'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
// in the registry's order (the hand-written items first, then the tools)
const KNOWN = ['blast', 'enzymes', 'enzymes-here', 'annotate-primers', 'design', 'tool:digest', 'tool:pcr', 'tool:gc-profile', 'tool:align-reads', 'tool:library-search']

describe('resolvePinned', () => {
  it('pins the curated DEFAULT when nothing was ever stored, in the order given', () => {
    // "Everything" was the default until 2026-10-09: twenty entries, nine visible at 1600 px, the modules dropped
    // without a word. Since 2026-11-19 it is the list of what is done most often, and in THAT order, not the registry's.
    expect(resolvePinned(null, KNOWN)).toEqual(['enzymes', 'annotate-primers', 'tool:library-search', 'tool:digest', 'tool:pcr', 'tool:align-reads'])
    expect(resolvePinned(null, KNOWN)).toEqual(DEFAULT_PINNED_IDS)
    // a default that names a module this build does not have is left out, the rest keep their order
    expect(resolvePinned(null, KNOWN.filter((id) => id !== 'tool:pcr'))).toEqual(['enzymes', 'annotate-primers', 'tool:library-search', 'tool:digest', 'tool:align-reads'])
  })

  it('keeps an EMPTY stored list empty', () => {
    // A user who unpinned everything must not get the default back on reload — that is the one
    // case where "no entries" and "no store" have to mean different things.
    expect(resolvePinned([], KNOWN)).toEqual([])
  })

  it('keeps the stored order, not the registry order', () => {
    expect(resolvePinned(['tool:gc-profile', 'blast'], KNOWN)).toEqual(['tool:gc-profile', 'blast'])
  })

  it('drops ids that no longer exist (a module was removed or renamed)', () => {
    expect(resolvePinned(['blast', 'tool:gone', 'design'], KNOWN)).toEqual(['blast', 'design'])
  })

  it('drops the stored pins of what is no bar item any more (the display options, undo, redo, help) and keeps Enzymes, which is a module', () => {
    const stored = ['undo', 'view', 'translation', 'fontsize', 'enzymes', 'annotate-primers', 'help', 'redo']
    expect(resolvePinned(stored, KNOWN)).toEqual(['enzymes', 'annotate-primers'])
  })

  it('turns a pin of a module that went into another into ONE pin of that one, at its place', () => {
    // Issue #206: Optimal digest, Manual digest and Compare digests became tool:digest.
    expect(resolvePinned(['blast', 'tool:optimal-digest', 'design'], KNOWN)).toEqual(['blast', 'tool:digest', 'design'])
    expect(resolvePinned(['tool:manual-digest', 'tool:compare-digests', 'tool:optimal-digest'], KNOWN)).toEqual(['tool:digest'])
    expect(resolvePinned(['tool:digest', 'tool:manual-digest'], KNOWN)).toEqual(['tool:digest'])
    // 2026-11-19: PCR specificity check and Find PCR primers became tool:pcr.
    expect(resolvePinned(['tool:pcr-specificity', 'blast', 'tool:pcr-region-primers'], KNOWN)).toEqual(['tool:pcr', 'blast'])
  })
})

describe('togglePinned', () => {
  it('unpins a pinned id and leaves the others where they are', () => {
    expect(togglePinned(['blast', 'design', 'enzymes'], 'design')).toEqual(['blast', 'enzymes'])
  })

  it('puts a newly pinned module at the END; the buttons already in the bar keep their places', () => {
    // Inverted on 2026-11-19: until then every pin re-sorted the whole list into the registry's order, which would
    // rearrange a bar that is in the user's (or the default's) own order.
    expect(togglePinned(['tool:library-search', 'enzymes'], 'blast')).toEqual(['tool:library-search', 'enzymes', 'blast'])
    expect(togglePinned([...DEFAULT_PINNED_IDS], 'design')).toEqual([...DEFAULT_PINNED_IDS, 'design'])
  })

  it('pinning what was just unpinned brings the same set back', () => {
    const once = togglePinned(KNOWN, 'design')
    expect([...togglePinned(once, 'design')].sort()).toEqual([...KNOWN].sort())
  })
})

// The wiring, on the source: TopBar and barItems reach the editor (and its stylesheet), which the node runner cannot load.
describe('what is in the bar', () => {
  const bar = read('./TopBar.tsx')
  const items = read('./barItems.tsx')
  const code = (rel: string) => read(rel).replace(/^\s*\/\/.*$/gm, '')

  it('every bar item is a module that is pinned or not: nothing is fixed in the bar, Enzymes included', () => {
    // 19.11.2026: Enzymes is logically a module too, like every other module, and gets no
    // special treatment. (Inverted: for one local build it was the one fixed button, and for one version the
    // three view controls were fixed too.)
    expect(code('./barItems.tsx')).not.toMatch(/\bfixed\b/)
    expect(code('./TopBar.tsx')).not.toMatch(/fixedItems|moduleItems|app-chrome__fixed/)
    expect(read('../index.css')).not.toMatch(/\.app-chrome__fixed/)
    expect(bar).toMatch(/const modules = items/)
    expect(bar).toMatch(/usePinnedBarItems\(modules\.filter\(\(i\) => !i\.info\?\.searchOnly\)\.map\(\(i\) => i\.id\)\)/)
    expect(items).toMatch(/launcher\(\s*'enzymes',\s*'Enzymes',/)
  })

  it('View, Translation and Font size are no bar items: they are the display options behind ONE gear', () => {
    // 19.11.2026 on 2.16.79: they fit into one small thing of their own, a gear on the right;
    // they had not earned their place in the bar.
    expect(items).not.toMatch(/\bcontrol\(/)
    expect(items).not.toMatch(/ViewMenu|TranslationControls|FontSizeControl/)
    const gear = read('./DisplayOptions.tsx')
    expect(gear).toMatch(/className="bp3-button bp3-icon-cog"/)
    expect(gear).toMatch(/<ViewToggles \/>/)
    expect(gear).toMatch(/<TranslationPanel \/>/)
    expect(gear).toMatch(/<FontSizeControl \/>/)
    // in the right anchors of the bar, in the editor context of the window in front
    expect(bar).toMatch(/<EditorNameContext\.Provider[^>]*>\s*<DisplayOptions/)
    expect(bar.indexOf('<DisplayOptions')).toBeGreaterThan(bar.indexOf('app-chrome__right'))
    // and none of the three has an opening and closing of its own left (one popover, not three inside it)
    expect(code('../editor/ViewMenu.tsx')).not.toMatch(/useOutsideClose|useState/)
    expect(code('../seqview/TranslationControls.tsx')).not.toMatch(/useOutsideClose|<details|<summary/)
  })

  it('undo, redo and help are no bar items (inverted from the old list: they were pinnable rows of the Tools menu)', () => {
    expect(items).not.toMatch(/launcher\(\s*'(undo|redo|help)'/)
    expect(items).not.toMatch(/doUndo|doRedo|canUndo|canRedo/)
  })

  it('a pinned module that does not fit continues in a further row: nothing is measured out and left unrendered', () => {
    expect(bar).not.toMatch(/useFittingItems|hiddenCount/)
    const css = read('../index.css')
    expect(css).toMatch(/\.app-chrome__pinned \{[^}]*flex-wrap: wrap;/)
    // overflow stays visible on the bar and on the zone: both host popovers
    expect(css).toMatch(/\.app-chrome \{[^}]*overflow: visible;/)
    expect(css).toMatch(/\.app-chrome__pinned \{[^}]*overflow: visible;/)
  })

  it('the Tools menu lists every module and names the pinned ones together', () => {
    expect(bar).toMatch(/filterBarItems\(modules, query\)/)
    expect(bar).toMatch(/className="app-bar-library__toolbar"/)
    expect(bar).not.toMatch(/📌|📍/)
    expect(bar).not.toMatch(/kind === 'control'/)
  })

  it('the pin marker of a row is a small pin whose SHAPE says the state: in a box when pinned, faint and without a box when not', () => {
    // Look "A", chosen on 2026-11-19 from five rendered side by side. Inverted from 2.16.79, whose marker was a
    // button of 74 px with the word Pin / Unpin (rejected as far too big).
    expect(bar).toMatch(/className=\{`bp3-button bp3-icon-pin app-bar-library__pin\$\{pinned \? ' is-pinned' : ''\}`\}/)
    expect(bar).not.toMatch(/\{pinned \? 'Unpin' : 'Pin'\}/)
    // no word on it, so it is named for a screen reader and in the tooltip
    expect(bar).toMatch(/aria-label=\{pinned \? `Unpin \$\{item\.label\}` : `Pin \$\{item\.label\}`\}/)
    expect(bar).toMatch(/aria-pressed=\{pinned\}/)
    const css = read('../index.css')
    const rule = (sel: string) => {
      const i = css.indexOf(sel + ' {')
      return i < 0 ? '' : css.slice(i, css.indexOf('}', i))
    }
    expect(rule('.bp3-dark .bp3-button.app-bar-library__pin')).toMatch(/width: 24px;[\s\S]*height: 24px;/)
    // the difference is the box (a shape), with the brightness of the glyph on top of it; never a colour alone
    expect(rule('.bp3-dark .bp3-button.app-bar-library__pin:not(.is-pinned):not(:hover)')).toMatch(/background: none;\s+box-shadow: none;/)
    expect(rule('.bp3-dark .bp3-button.app-bar-library__pin:not(.is-pinned)::before')).toMatch(/opacity: 0\.35;/)
  })

  it('a pinned module is unpinned from the bar itself by a right-click', () => {
    expect(bar).toMatch(/onContextMenu=/)
    expect(bar).toMatch(/Unpin from toolbar/)
  })
})
