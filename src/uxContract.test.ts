// The machine-checkable half of docs/SeqEditor_UX-Contract.md (phase B of the 2.0 UX review).
//
// The contract's other guards already exist and stay where they are — moduleNeeds.test.ts (a module
// declares what it acts on), barItemSearch.test.ts (it declares what it is FOR), a11yClickables
// (it can be operated without a mouse), noGermanUiStrings (it speaks English). What is added here
// is the set of rules that had NO guard at all, each of which had already been broken:
//
//   C0  U1  — nothing destructive goes through a native dialog
//   C1  U8  — a right-click-only action is a WORKBENCH in the wrong place (the issue #118 shape)
//   C2  U3  — no module refuses with the sentence its own gate already guarantees
//   C2b U9  — one condition, one word for the thing it names
//   C3  U5  — no user-facing string addresses the reader
//   C4  U10 — every modal can be closed from the keyboard
//
// ALL OF THESE NOW HOLD AT ZERO. They did not when they were written on 2026-08-31 — C2, C2b and
// C3 were pinned to lists of 5, 6 and 12 known violations, and the ratchet did what it was built to
// do: fixing them FAILED the build until the lists were emptied here. What is left is C1's
// deliberate baseline (three context actions that belong on the right-click, see below). A guard
// that fails on the day it is written protects nothing, and one whose exceptions are a vague
// allowlist is where findings go to die — so each baseline is asserted as an EXACT set: a new
// violation fails, and fixing an old one ALSO fails until the list is shortened. The inventory that
// produced them is dev/ux-inventory/module-surface-inventory.mjs; the findings are written up in
// docs/audits/SeqEditor_UX-Surface-Inventory_2026-08-31.md.
//
// Source-scanning rather than importing, for the reason every sweep in this repo is: registry.ts
// drags @teselagen/ove/ove.css into the node module graph, which the test environment cannot parse.
// The cost is that a renamed field would silently return zero rows, so every extractor asserts it
// found something first.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, relative, sep } from 'node:path'

const SRC = resolve(__dirname)
const rel = (p: string) => `src/${relative(SRC, p).split(sep).join('/')}`

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.tsx?$/.test(entry) && !entry.includes('.test.')) out.push(p)
  }
  return out
}

/** Comments are not shipped: a rule about what the USER reads must not fire on a code comment. */
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')

const FILES = sourceFiles(SRC)

// ---------------------------------------------------------------------------
// C0 (U1) — a destructive action asks through ConfirmProvider, never through the browser.
// ---------------------------------------------------------------------------
describe('C0 — destructive actions ask through the app, not the browser', () => {
  it('no window.confirm / window.alert anywhere in src', () => {
    const offenders = FILES.filter((f) => /window\.(confirm|alert)\s*\(/.test(stripComments(readFileSync(f, 'utf8'))))
    expect(offenders.map(rel)).toEqual([])
  })

  // window.prompt survives on purpose, in ONE place: saveTextAs falls back to it when no `askName`
  // is handed in, which only happens in tests. Pinned so a second one cannot appear quietly.
  it('window.prompt exists only as saveTextAs’s test fallback', () => {
    const offenders = FILES.filter((f) => /window\.prompt\s*\(/.test(stripComments(readFileSync(f, 'utf8'))))
    expect(offenders.map(rel)).toEqual(['src/io/saveTextAs.ts'])
  })
})

// ---------------------------------------------------------------------------
// C1 (U8) — an action offered only in the right-click menu is invisible to the module search.
// ---------------------------------------------------------------------------
describe('C1 — a workbench is reachable from the module list; a context action is not required to be', () => {
  /**
   * The haystack is every module's LABEL **and** its keywords. Labels alone reported "BLAST at
   * NCBI" as unreachable, which is false — it is in the bar as "BLAST" and declares 'NCBI' as a
   * keyword, so the search does find it. That false positive was the instrument's, not the app's,
   * and it is the reason this comment exists.
   */
  function moduleVocabulary(): string {
    const bar = readFileSync(join(SRC, 'workspace/barItems.tsx'), 'utf8')
    const registry = readFileSync(join(SRC, 'tools/registry.ts'), 'utf8')
    const toolSrc = [...registry.matchAll(/from '([^']+)'/g)]
      .map((m) => m[1])
      .filter((p) => p.endsWith('Tool'))
      .map((p) => readFileSync(`${resolve(join(SRC, 'tools'), p)}.tsx`, 'utf8'))
    expect(toolSrc.length, 'the registry imports no tools — has its shape changed?').toBeGreaterThanOrEqual(8)
    return [bar, ...toolSrc].join('\n').toLowerCase()
  }

  function rightClickOnly(): string[] {
    const docPane = readFileSync(join(SRC, 'workspace/DocPane.tsx'), 'utf8')
    const items = [...new Set([...docPane.matchAll(/\{\s*text:\s*'([^']+)'/g)].map((m) => m[1]))]
    expect(items.length, 'no right-click items parsed — has DocPane’s shape changed?').toBeGreaterThanOrEqual(4)
    const vocab = moduleVocabulary()
    return items.filter((text) =>
      !text
        .replace(/[….]+$/, '')
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3)
        .every((w) => vocab.includes(w)),
    )
  }

  // BASELINE (2026-08-31). These three are right-click-only ON PURPOSE and are not to be "fixed":
  // they are CONTEXT ACTIONS on a marked range, and right-click is where every sequence editor puts
  // them (finding F1, closed the day it was filed: this is intuitive enough, and a module of its
  // own for it would be overdone).
  //
  // WHAT THIS ASSERTION IS FOR, then: a NEW entry here means somebody should ASK which kind it is —
  // a WORKBENCH (opens a window, carries its own state, is gone looking for) belongs in the module
  // list, and one reachable only by right-click is the issue #118 defect; a context action belongs
  // exactly where it is. See U8 in docs/SeqEditor_UX-Contract.md. Do not read a failure here as
  // "make it a module".
  it('no NEW action becomes right-click-only without that question being asked', () => {
    expect(rightClickOnly().sort()).toEqual([
      'Create Forward Primer',
      'Create Reverse Primer',
      'Reverse Complement Selection',
    ])
  })
})

// ---------------------------------------------------------------------------
// C2 (U3) — a refusal names a condition that is not already guaranteed.
// ---------------------------------------------------------------------------
describe('C2 — a refusal names the condition that was actually tested', () => {
  interface Refusal { file: string; message: string; title: string }

  function refusalsIn(src: string): Omit<Refusal, 'file'>[] {
    return [...src.matchAll(/toastr\?\.(?:warning|error)\(\s*(?:'([^']*)'|`([^`]*)`)\s*,\s*'([^']*)'/g)].map((m) => ({
      message: m[1] ?? m[2],
      title: m[3],
    }))
  }

  function toolRefusals(): Refusal[] {
    const registry = readFileSync(join(SRC, 'tools/registry.ts'), 'utf8')
    const out: Refusal[] = []
    for (const p of [...registry.matchAll(/from '([^']+)'/g)].map((m) => m[1]).filter((p) => p.endsWith('Tool'))) {
      const file = `${resolve(join(SRC, 'tools'), p)}.tsx`
      const src = readFileSync(file, 'utf8')
      const gate = src.match(/gate:\s*'(none|construct|selection)'/)?.[1]
      if (gate === 'none') continue
      for (const r of refusalsIn(src)) out.push({ ...r, file: rel(file) })
    }
    expect(out.length, 'no tool refusals parsed — has the toastr call shape changed?').toBeGreaterThan(0)
    return out
  }

  // FIXED 2026-08-31 (finding F2), and the shape of the bug is worth keeping: a tool gated on
  // 'construct' can only be launched with a sequence window focused, so `if (!ctx.sequence)` fires
  // for exactly one input — a construct that IS open and has no bases in it. Five modules answered
  // that with "Open a sequence first", i.e. told the user to do what they had just done, with no
  // second sentence to learn the real condition from. They now name what was tested ("This
  // construct has no bases yet"). Held at zero.
  it('no module refuses with the sentence its own gate already guarantees', () => {
    const offenders = toolRefusals()
      .filter((r) => /^Open (a|the) \w+/i.test(r.message))
      .map((r) => `${r.file} :: ${r.message}`)
      .sort()
    expect(offenders).toEqual([])
  })

  // C2b (U9) — one condition, one word. The gate calls the thing a window holds a CONSTRUCT, and so
  // does every module's target line and the workspace's own empty state ("Open a construct to
  // start."); a refusal that calls the same thing a "sequence" reads as a second, different
  // precondition.
  //
  // Scanned over EVERY "Open a … first" the app can show, not only over toasts: the same sentence
  // is JSX text in AnnotatePrimersDialog, and a toast-only sweep walked past it — the same blind
  // spot that let a German button ship past noGermanUiStrings' first version.
  it('no refusal invents a second word for the thing a window holds', () => {
    const gateNoun = readFileSync(join(SRC, 'tools/moduleNeeds.ts'), 'utf8').match(/'Open a (\w+) first'/)?.[1]
    expect(gateNoun).toBe('construct')
    const offenders: string[] = []
    for (const f of FILES) {
      const src = stripComments(readFileSync(f, 'utf8'))
      for (const m of src.matchAll(/Open (?:a|the) (\w+)(?:[^.<'"`]*?)first[^.<'"`]*/g)) {
        if (m[1] !== gateNoun) offenders.push(`${rel(f)} :: ${m[0].trim()}`)
      }
    }
    expect([...new Set(offenders)].sort()).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// C3 (U5) — the product does not address its reader.
// ---------------------------------------------------------------------------
describe('C3 — user-facing text is unpersonal', () => {
  /**
   * Exempt on purpose: the feedback dialog is a form the user is filling in about themselves, and
   * the pre-filled report body is the sentence they are being asked to complete. That is the one
   * register where second person is correct, and calling it a violation would make the rule read as
   * arbitrary — which is how a guard stops being obeyed.
   */
  const EXEMPT_FILE = 'src/workspace/FeedbackDialog.tsx'
  const EXEMPT_TEXT = /Anything you remember helps/

  function secondPerson(): string[] {
    const out: string[] = []
    for (const f of FILES) {
      if (rel(f) === EXEMPT_FILE) continue
      const src = stripComments(readFileSync(f, 'utf8'))
      const patterns = [
        // every string / template literal of 6+ chars…
        /(?<![A-Za-z0-9_])('[^'\n]{6,}'|"[^"\n]{6,}"|`[^`\n]{6,}`)/g,
        // …and JSX text, which is exactly as user-facing and is not a literal (the trap that let a
        // German button ship past noGermanUiStrings' first version).
        />[^<>{}]{6,}</g,
      ]
      for (const p of patterns) {
        let m: RegExpExecArray | null
        while ((m = p.exec(src))) {
          const text = m[0].replace(/\s+/g, ' ').trim()
          if (!/\b(you|your|yours)\b/i.test(text)) continue
          if (EXEMPT_TEXT.test(text)) continue
          out.push(`${rel(f)} :: ${text}`)
        }
      }
    }
    return [...new Set(out)].sort()
  }

  // FIXED 2026-08-31 (finding F6). Twelve strings addressed the reader, including the exact
  // phrase named as the counter-example on 2026-08-04 ("in your folders", where the rule
  // gave was "Searches all constructs in a folder"). Held at zero — the empty list is the point:
  // this is the assertion that will fail on the next one typed.
  it('no string addresses the reader', () => {
    expect(secondPerson()).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// C4 (U10) — a modal that traps the keyboard must give it back.
// ---------------------------------------------------------------------------
describe('C4 — every modal can be closed from the keyboard', () => {
  /**
   * A modal is a card over a BACKDROP — fixed AND covering the viewport. A tooltip and a minimap are
   * positioned elements, not modals; counting them produced four findings that were all wrong on the
   * first run of this sweep, which is the modularity-audit failure mode in miniature and the reason
   * the shape test is this specific.
   */
  it('no modal is without an Escape route', () => {
    const offenders: string[] = []
    for (const f of FILES) {
      if (rel(f) === 'src/workspace/Overlay.tsx') continue
      const src = readFileSync(f, 'utf8')
      const viaOverlay = /<Overlay\b/.test(src)
      const ownBackdrop =
        /position:\s*'fixed'/.test(src) &&
        /(inset:\s*0|top:\s*0[\s\S]{0,120}left:\s*0[\s\S]{0,120}right:\s*0)/.test(src)
      if (!viaOverlay && !ownBackdrop) continue
      if (!viaOverlay && !/key === 'Escape'/.test(src)) offenders.push(rel(f))
    }
    expect(offenders.sort()).toEqual([])
  })

  // The sweep above is only worth anything if it is finding the modals at all — six of them today.
  // Asserting the count separately is what turns "no offenders" into evidence rather than into the
  // silence of a scan that matched nothing.
  it('finds the dialogs it is meant to be checking', () => {
    const modals = FILES.filter((f) => /<Overlay\b/.test(readFileSync(f, 'utf8')) && rel(f) !== 'src/workspace/Overlay.tsx')
    expect(modals.map(rel).sort()).toEqual([
      'src/enzymes/EnzymePanel.tsx',
      'src/enzymes/EnzymesInSelectionDialog.tsx',
      'src/enzymes/NewEnzymeDialog.tsx',
      'src/workspace/AnnotatePrimersDialog.tsx',
      'src/workspace/ConfirmDialog.tsx',
      'src/workspace/FeedbackDialog.tsx',
      'src/workspace/HelpDialog.tsx',
    ])
  })
})
