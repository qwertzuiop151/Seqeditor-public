import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { getKnownEnzyme, getAllType2SEnzymes, buildEnzyme, getAllEnzymeDefs, getAllEnzymesByName } from './enzymeData'
import { bpsToRegexString, reverseComplementSite } from './bpsToRegex'

/** Every .ts/.tsx under src/, so a guard can enumerate call sites instead of naming a file. */
function listSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listSourceFiles(full))
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

/** Source with comments blanked out, so a `<Editor>` written in prose is not counted as a mount. */
function stripComments(src: string): string {
  return src.replace(/\/\*[^]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
}

// Type IIS enzymes must be present and correctly flagged — they cut outside their recognition site,
// so a missing `isType2S` silently misplaces cut positions. Named enzymes below are test DATA, not a
// privileged set.
describe('enzyme set — Type IIS availability (BL-06 critical)', () => {
  it('BsaI and BbsI resolve with correct recognition sites', () => {
    const bsai = getKnownEnzyme('BsaI')
    const bbsi = getKnownEnzyme('BbsI')
    expect(bsai).toBeTruthy()
    expect(bbsi).toBeTruthy()
    expect(bsai!.site).toContain('ggtctc')
    expect(bbsi!.site).toContain('gaagac')
    expect(bsai!.isType2S).toBe(true)
    expect(bbsi!.isType2S).toBe(true)
  })

  it('getAllType2SEnzymes is comprehensive and flags its members', () => {
    const all = getAllType2SEnzymes()
    expect(Object.keys(all).length).toBeGreaterThan(20)
    for (const n of ['bsai', 'bbsi', 'bsmbi', 'sapi']) {
      expect(all[n], n).toBeTruthy()
      expect(all[n].isType2S).toBe(true)
    }
  })
})

describe('buildEnzyme — custom / institute enzyme construction', () => {
  it('builds forward/reverse regex from an unambiguous site', () => {
    const enz = buildEnzyme({ name: 'MyEnz', site: 'GGTCTC', topSnipOffset: 1, bottomSnipOffset: 5 })
    expect(enz.site).toBe('ggtctc')
    expect(enz.forwardRegex).toBe('ggtctc')
    expect(enz.reverseRegex).toBe('gagacc') // revcomp of ggtctc
    expect(enz.topSnipOffset).toBe(1)
    expect(enz.bottomSnipOffset).toBe(5)
  })

  it('expands IUPAC ambiguity codes correctly in both regexes', () => {
    // site "grycc": g, r=[ga], y=[tc], c, c
    const enz = buildEnzyme({ name: 'Amb', site: 'grycc', topSnipOffset: 0, bottomSnipOffset: 0 })
    expect(enz.forwardRegex).toBe(bpsToRegexString('grycc'))
    expect(enz.forwardRegex).toBe('g[ga][tc]cc')
    // reverse regex derived from revcomp of the SITE (valid regex, not mangled)
    expect(enz.reverseRegex).toBe(bpsToRegexString(reverseComplementSite('grycc')))
    // revcomp(grycc) = gg r y c -> "ggryc"? check via helper
    expect(reverseComplementSite('grycc')).toBe('ggryc')
    expect(enz.reverseRegex).toBe('gg[ga][tc]c')
  })
})

// ONE enzyme universe for all three views.
//
// The app shipped with two. Our maps, panel, digest and dialogs ran on getAllEnzymeDefs (267 OVE
// defaults + 86 lab-kit enzymes that exist only in aliasedEnzymesByName), while OVE's Sequence Map
// built its cut sites from {...defaultEnzymesByName, ...additionalEnzymes} and DocPane passed it
// getCustomEnzymes() — the user's hand-built enzymes only. Measured live: with EcoRI and AgeI
// selected, the circular map drew both and the Sequence Map drew EcoRI alone. AgeI is a bottle in
// this lab's freezer.
describe('one enzyme universe reaches OVE too', () => {
  it('exposes the whole universe in the shape OVE\'s additionalEnzymes prop takes', () => {
    const byName = getAllEnzymesByName()
    const defs = getAllEnzymeDefs()
    expect(Object.keys(byName)).toHaveLength(defs.length)
    // Keyed by LOWER-CASE name: OVE spreads this over defaultEnzymesByName, which is keyed that way,
    // so a differently-cased key would add a duplicate instead of overriding.
    expect(Object.keys(byName).every((k) => k === k.toLowerCase())).toBe(true)
    for (const d of defs) expect(byName[d.name.toLowerCase()]?.name).toBe(d.name)
  })

  it('carries the lab-kit enzymes OVE does not ship', () => {
    const byName = getAllEnzymesByName()
    // Each of these is in the lab's FastDigest kit and absent from OVE's 267 defaults.
    for (const n of ['agei', 'acc65i', 'bcli', 'acii', 'esp3i', 'rsai', 'hpaii', 'nsii']) {
      expect(byName[n], `${n} must reach OVE`).toBeTruthy()
      expect(byName[n].site, `${n} needs a real recognition site`).toBeTruthy()
    }
  })

  it('lets a user-built enzyme override a stock one of the same name', () => {
    const mine = { name: 'EcoRI', site: 'gaattc', forwardRegex: 'gaattc', reverseRegex: 'gaattc', topSnipOffset: 1, bottomSnipOffset: 5, color: '#ff0000' }
    const byName = getAllEnzymesByName({ ecori: mine })
    expect(byName['ecori'].color).toBe('#ff0000')
  })

  // THE GUARD THAT MATTERS, and it used to look at ONE file (issue #119).
  //
  // It asserted that DocPane hands OVE the whole universe — which was true, and stayed true, while
  // `SelectionSequenceView` mounted a second <Editor> and handed it `getCustomEnzymes()` alone. A
  // guard only checks what it looks at, so this one now enumerates every <Editor> in src/ instead
  // of naming a file: the enumeration is the point, since the next editor is the one nobody
  // remembers to add here.
  it('EVERY <Editor> in src/ is fed the one universe, not the custom-enzyme store', () => {
    const root = resolve(__dirname, '..')
    // COUNTED, not parsed. Matching a whole `<Editor …>` tag with a regex is the trap
    // `a11yClickables.test.ts` already documents: the `>` inside an arrow-function prop ends the
    // match early, so the props that follow become invisible and the guard passes on a tag it never
    // read. Counting is immune to that — one editor, one universe — and the comparison names both
    // numbers when it fails.
    const seen: string[] = []
    for (const file of listSourceFiles(root)) {
      const code = stripComments(readFileSync(file, 'utf8'))
      const editors = (code.match(/<Editor[\s>]/g) ?? []).length
      if (!editors) continue
      const rel = file.slice(root.length + 1)
      seen.push(rel)
      expect((code.match(/additionalEnzymes=\{/g) ?? []).length, `${rel}: every <Editor> needs additionalEnzymes`).toBe(editors)
      expect(code, `${rel}: the set must come from useEnzymeUniverse, not a second expression`)
        .toMatch(/useEnzymeUniverse\(\)/)
      expect(code, `${rel}: getCustomEnzymes() alone is the bug this guard exists for`)
        .not.toMatch(/additionalEnzymes=\{getCustomEnzymes\(\)\}/)
    }
    // If this drops the scan is broken, not the app: a guard that measures nothing passes, which is
    // how the previous version of this one survived the bug it existed to catch.
    expect(seen.length, 'the <Editor> scan found nothing — the scan is broken').toBeGreaterThanOrEqual(3)
  })

  // The hook is the single definition those call sites read; it must be the WHOLE universe.
  it('useEnzymeUniverse builds the universe, not a subset', () => {
    const src = readFileSync(resolve(__dirname, 'useEnzymeUniverse.ts'), 'utf8')
    expect(src).toMatch(/getAllEnzymesByName\(getCustomEnzymes\(\)\)/)
  })
})

describe('hard-coded enzyme aliases', () => {
  it('PaqCI is AarI: found by either name and either case, with the same site and cut, printed as typed', () => {
    const aari = getKnownEnzyme('AarI')!
    const paqci = getKnownEnzyme('PaqCI')!
    expect(aari).toBeDefined()
    expect(paqci).toBeDefined()
    expect(paqci.name).toBe('PaqCI') // the name the user typed, as for Eco31I
    expect(getKnownEnzyme('paqci')!.name).toBe('PaqCI')
    expect(paqci.site).toBe(aari.site)
    expect(paqci.forwardRegex).toBe(aari.forwardRegex)
    expect([paqci.topSnipOffset, paqci.bottomSnipOffset]).toEqual([aari.topSnipOffset, aari.bottomSnipOffset])
    expect(aari.aliases).toContain('PaqCI')
    expect(paqci.aliases).toContain('AarI')
  })

  it('leaves every other enzyme alone', () => {
    expect(getKnownEnzyme('Eco31I')).toBeDefined()
    expect(getKnownEnzyme('BsaI')!.aliases).not.toContain('PaqCI')
    expect(getKnownEnzyme('NoSuchEnzyme')).toBeUndefined()
  })
})
