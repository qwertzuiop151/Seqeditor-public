// The actions that take the oligos out of the Custom cloning window are BLUE primary buttons, and the Oligos section can be folded. 03.11.2026:
// Copy and Add to oligo tables went unseen (literally; that must not happen again); they were minimal text buttons. A source guard: the view
// reaches ove.css, which the node tests cannot load (docs/SeqEditor_UX-Contract.md U15).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = readFileSync(join(__dirname, 'PlanResult.tsx'), 'utf8').replace(/\r\n/g, '\n') // the source has Windows line ends
// The oligo list the user works in is chosen by a component of its own since 20.11.2026 (issue #208: the Design part of the PCR window needs the same pills and the same buttons' flow)
const chooser = readFileSync(join(__dirname, 'OligoListChooser.tsx'), 'utf8').replace(/\r\n/g, '\n')

describe('the actions of the Oligos section', () => {
  // REVISED in the UI prototype R61: Copy and Add to oligo tables were blue at once (U15, 03.11.2026: unseen as minimal text buttons); they are ordinary buttons of the same size and place
  // now, and the blue is on the ONE next required step (oligoStepBlue), so Add to oligo tables is blue at its step and Copy never (it is optional). Neither is a minimal button again.
  it('Copy and Add to oligo tables are buttons of the section (not minimal ones); the blue is on the next step only', () => {
    expect(src).not.toMatch(/const primaryButton = /)
    expect(src).toMatch(/className=\{stepButton\(false\)\} onClick=\{\(\) => void copyOligos\(\)\}/)
    expect(src).toMatch(/className=\{stepButton\(blue\.add\)\} onClick=\{addToTables\}/)
    expect(src).not.toMatch(/className=\{iconButton\} onClick=\{\(\) => void copyOligos\(\)\}/)
    expect(src).not.toMatch(/className=\{iconButton\} onClick=\{addToTables\}/)
  })

  it('the buttons stand next to the title, not pushed to the far edge by a spacer (they went unseen there)', () => {
    // the title row, from the fold button to the label of the last button: the label is searched AFTER the start (the comment above the table names the button too, earlier in the file, and a slice
    // that ends before it starts is empty, so that a spacer in the row could not be seen: review of the tests, clt2-02)
    const from = src.indexOf('aria-expanded={oligosOpen}')
    const to = src.indexOf('Add to oligo tables\n', from)
    expect(from).toBeGreaterThan(-1)
    expect(to).toBeGreaterThan(from)
    const header = src.slice(from, to)
    for (const label of ['Number oligos\n', "'Copy new' : 'Copy'", 'Copy all\n']) expect(header, label).toContain(label)
    expect(header).not.toMatch(/flex: 1 \}\} \/>/)
    expect(header).not.toMatch(/marginLeft:\s*['"]auto['"]/)
  })

  it('the Family page action bar keeps oligo buttons and the Method selector clustered together with no far-right spacer', () => {
    const familyPage = readFileSync(join(__dirname, 'FamilyPage.tsx'), 'utf8').replace(/\r\n/g, '\n')
    const from = familyPage.indexOf('<span style={sectionTitle}>Family oligos</span>')
    const to = familyPage.indexOf('<OligoListChooser', from)
    expect(from).toBeGreaterThan(-1)
    expect(to).toBeGreaterThan(from)
    const bar = familyPage.slice(from, to)
    for (const label of ['Number oligos\n', 'Add to oligo tables\n', 'data-family-method=""']) expect(bar, label).toContain(label)
    expect(bar).not.toMatch(/flex:\s*1/)
    expect(bar).not.toMatch(/marginLeft:\s*['"]auto['"]/)
  })

  // the section PCRs (10.12.2026, his idea: one table, copied for a spreadsheet): its button is an ordinary one beside the title, like Copy of the Oligos section; blue is only the one next required step
  it('Copy table, in the title row of the section PCRs, is an ordinary button next to the title: not blue, not minimal, no spacer', () => {
    const section = readFileSync(join(__dirname, 'PcrSection.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(section).toMatch(/className=\{stepButton\(false\)\} onClick=\{onCopy\}/)
    expect(section).not.toMatch(/bp3-intent-primary/)
    const from = section.indexOf('<span style={sectionTitle}>PCRs</span>')
    const to = section.indexOf('Copy table\n', from)
    expect(from).toBeGreaterThan(-1)
    expect(to).toBeGreaterThan(from)
    expect(section.slice(from, to)).not.toMatch(/flex: 1/)
  })

  it('starts folded: it is open only where its store says "1", and it holds no copy of that in state', () => {
    expect(src).toMatch(/useSyncExternalStore\(oligosOpenStore\.subscribe, oligosOpenStore\.read\) === '1'/)
    expect(src).toMatch(/oligosOpenStore\.write\(oligosOpen \? '0' : '1'\)/)
    // the one state of the window is which PCR checks are open (appended below the PCRs table since 30.11.2026); the open flag of this section is none
    expect(src).not.toMatch(/useState[^\n]*oligosOpen/)
    expect(src.match(/useState</g)).toHaveLength(1)
    expect(src).toMatch(/const \[checks, setChecks\] = useState<number\[\]>\(\[\]\)/)
  })

  it('the list is chosen with pills, not a native select, and Custom cloning uses the shared chooser', () => {
    expect(chooser).toMatch(/role="radiogroup" aria-label="Oligo table"/)
    expect(chooser).not.toMatch(/<select/)
    // `step` (UI prototype P5): the chooser says beside the pills what is missing before the oligos can be numbered and added
    // a tile chosen in the window is told to the window (a window opened from a file names its oligos by the chosen list only from then on), and then written to the store the pills read
    expect(src).toMatch(/<OligoListChooser tables=\{tables\} fileLists=\{fileLists\} chosen=\{chosen\} chooseList=\{\(tileName\) => \{\s*onChooseList\?\.\(\)\s*chooseList\(tileName\)\s*\}\} standalone step=\{step\} line=\{stepLine\} \/>/)
    expect(src).not.toMatch(/<select|role="radiogroup"/) // the pills exist once
  })

  it('the chosen pill is the pressed segment button (UI prototype R61, a project rule: blue is the one next step, not the chosen option) and carries no tick in its name', () => {
    expect(chooser).toContain('className={segmentButtonClass(on)}')
    expect(chooser).not.toMatch(/bp3-intent-primary/)
    expect(chooser).not.toMatch(/bp3-icon-tick/)
  })

  // 20.11.2026: the lists are managed through ONE button in every window (OligoListsButton, its menu the shared OligoTablePicker); the chooser shows it beside the pills
  it('a list can be added to the shared set from the window while lists are loaded (through the one oligo-lists button, one definition)', () => {
    expect(chooser).toMatch(/import OligoListsButton from '\.\.\/\.\.\/workspace\/OligoListsButton'/)
    expect(chooser).toMatch(/\{standalone && <OligoListsButton api=\{tables\} [^\n]*\/>\}/)
    expect(chooser).toMatch(/return standalone \? <OligoListsButton api=\{tables\} \/> : null/)
    const button = readFileSync(join(__dirname, '../../workspace/OligoListsButton.tsx'), 'utf8')
    expect(button).toMatch(/<OligoTablePicker api=\{api\} \/>/) // the menu IS the shared picker, not a copy
    const picker = readFileSync(join(__dirname, '../../workspace/OligoTablePicker.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(picker.match(/<DataLinkButton what="folder"/g)?.length).toBe(1) // the button exists once (a data-link button since the UI prototype G1)
  })

  it('Number oligos is blue at its step, and the oligos go to the list that was chosen', () => {
    expect(src).toMatch(/className=\{stepButton\(blue\.number\)\} onClick=\{numberOligos\}/)
    // what the buttons do moved to oligoListActions.ts on 12.11.2026 (tested there by running it: oligoListActions.test.ts); the view hands the CHOSEN list to both
    expect(src).toMatch(/numberNewOligos\(\{ chosen: chosen!, refreshFiles: tables\.refreshFiles, newOligos, rename: onRenamePrimer \}\)/)
    // (the name-clash check reads the names the oligos are WRITTEN under, `newOligos`: the call no longer hands over the plan's own list of oligos, package 6 cui1-05)
    expect(src).toMatch(/addNewOligosToList\(\{ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos: copyOrAddOligos \}\)/)
    expect(src).not.toMatch(/writeOligosIntoTable|namesForNew/) // the view decides nothing of the chain itself
    expect(src).not.toMatch(/tables\.addOligos\(chosen\.name/) // and not first into a copy of the app's own
    expect(src).not.toMatch(/Custom cloning oligos/) // the old fixed entry
  })

  it("the section folds, remembers it, and keeps the plan's warnings outside the fold", () => {
    expect(src).toMatch(/aria-expanded=\{oligosOpen\}/)
    expect(src).toMatch(/\{oligosOpen && \(\s*<table/)
    // the warnings come after the closing of the fold, so a folded section still shows them (nothing is hidden, a project rule)
    expect(src.indexOf(')}\n        {plan.warnings.map')).toBeGreaterThan(src.indexOf('{oligosOpen && ('))
  })

  // The Design part of the PCR window (issue #208) has the same chain of actions, by the same functions, and the same look
  describe('the Design part of the PCR window (issue #208)', () => {
    const design = readFileSync(join(__dirname, '../pcr/RegionDesignView.tsx'), 'utf8').replace(/\r\n/g, '\n')

    // REVISED in the UI prototype R61: the three buttons were blue at once (U15); only the ONE next required step is blue now and the blue moves with the step (oligoStepBlue):
    // Number oligos, then Add to oligo tables; Copy is optional and keeps the ordinary look. They stand where they stood, next to the title, with the labels of Custom cloning.
    it('Number oligos, Copy and Add to oligo tables stand next to the title, with the labels of Custom cloning; the blue is on the next step only', () => {
      expect(design).not.toMatch(/const primaryButton = /)
      expect(design).toMatch(/className=\{stepButton\(blue\.number\)\} onClick=\{numberOligos\}/)
      expect(design).toMatch(/className=\{stepButton\(false\)\} onClick=\{\(\) => void copyOligos\(\)\}/)
      expect(design).toMatch(/className=\{stepButton\(blue\.add\)\} onClick=\{addToTables\}/)
      for (const label of ['Number oligos', 'Copy', 'Add to oligo tables']) expect(design).toMatch(new RegExp(`\\n\\s+${label}\\n\\s+</button>`))
      const from = design.indexOf('Primers for the selection')
      const to = design.indexOf('Add to oligo tables\n', from)
      expect(from).toBeGreaterThan(-1)
      expect(to).toBeGreaterThan(from)
      const header = design.slice(from, to)
      for (const label of ['Number oligos\n', 'Copy\n']) expect(header, label).toContain(label)
      expect(header).not.toMatch(/flex: 1 \}\} \/>/)
      expect(header).not.toMatch(/marginLeft:\s*['"]auto['"]/)
    })

    it('the oligos are named and entered by the functions of Custom cloning, into the CHOSEN list, and the view decides nothing of the chain itself', () => {
      expect(design).toMatch(/numberNewOligos\(\{ chosen: chosen!, refreshFiles: tables\.refreshFiles, newOligos, rename \}\)/)
      expect(design).toMatch(/addNewOligosToList\(\{ chosen: chosen!, refreshFiles: tables\.refreshFiles, primers: [^\n]*newOligos \}\)/)
      expect(design).not.toMatch(/writeOligosIntoTable|namesForNew|tables\.addOligos\(chosen/)
      expect(design).toMatch(/useOwnOligoList\(tables, 'PCR'\)/)
      expect(design).toMatch(/<OligoListChooser [^>]*standalone=\{false\}/) // the window's own bar adds lists; the pills only choose
      expect(design).not.toMatch(/<select/)
    })
  })
})

// The Golden Gate window hands its product on with Open product: the same class of action (a window's result taken out to where the user works on with it), so the same look and the same place
// (review layer D, finding ggt-06: a project rule and the UX contract U15 name it, and the guard had no line for it; the button turned minimal changed no test). The class of the button that the
// window really renders is read by the behaviour flow B8 of dev/golden-gate/golden-gate-end-to-end-window-behaviours.mjs; this is the source guard beside it.
describe('the Open product button of the Golden Gate window', () => {
  const golden = readFileSync(join(__dirname, '../goldengate/GoldenGateView.tsx'), 'utf8').replace(/\r\n/g, '\n')
  const button = /<button\b([^>]*)>\s*Open product\s*<\/button>/.exec(golden)

  // REVISED in the UI prototype R61: the button was blue always (a faded blue while the ring is open); it is blue while it can act (the ring is closed, the end of the path through the
  // window) and the ordinary look otherwise, never a minimal one.
  it('is blue while it can act and ordinary otherwise (stepButton), not a minimal one', () => {
    expect(button).not.toBeNull()
    expect(button![1]).toMatch(/className=\{opensAMap\(stepButton\(productOk\)\)\}/) // the blue from stepButton and the sign that it opens a map (ui/opensAMap.ts)
    expect(button![1]).not.toMatch(/bp3-minimal/)
    expect(golden.match(/Open product\s*<\/button>/g)).toHaveLength(1) // the one button
  })

  it('stands next to the name of the product, not pushed to the far edge by a spacer', () => {
    const from = golden.indexOf('aria-label="Product name"')
    const header = golden.slice(from, golden.indexOf('Open product', from)) // the first mention of the button is in the comment on top of the file
    expect(from).toBeGreaterThan(0)
    expect(header.length).toBeGreaterThan(0)
    expect(header).not.toMatch(/flex: 1 \}\} \/>/)
    expect(header).not.toMatch(/marginLeft:\s*['"]auto['"]/)
  })
})
