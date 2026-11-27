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
  it('Copy and Add to oligo tables are primary (blue) buttons, not minimal ones', () => {
    expect(src).toMatch(/const primaryButton = 'bp3-button bp3-small bp3-intent-primary'/)
    expect(src).toMatch(/className=\{primaryButton\} onClick=\{\(\) => void copyOligos\(\)\}/)
    expect(src).toMatch(/className=\{primaryButton\} onClick=\{addToTables\}/)
    expect(src).not.toMatch(/className=\{iconButton\} onClick=\{\(\) => void copyOligos\(\)\}/)
    expect(src).not.toMatch(/className=\{iconButton\} onClick=\{addToTables\}/)
  })

  it('the buttons stand next to the title, not pushed to the far edge by a spacer (they went unseen there)', () => {
    const header = src.slice(src.indexOf('aria-expanded={oligosOpen}'), src.indexOf('Add to oligo tables'))
    expect(header).not.toMatch(/flex: 1 \}\} \/>/)
  })

  it('starts folded', () => {
    expect(src).toMatch(/readString\(OLIGOS_OPEN_KEY, '0'\) === '1'/)
  })

  it('the list is chosen with pills, not a native select, and Custom cloning uses the shared chooser', () => {
    expect(chooser).toMatch(/role="radiogroup" aria-label="Oligo list"/)
    expect(chooser).not.toMatch(/<select/)
    expect(src).toMatch(/<OligoListChooser tables=\{tables\} fileLists=\{fileLists\} chosen=\{chosen\} chooseList=\{chooseList\} standalone \/>/)
    expect(src).not.toMatch(/<select|role="radiogroup"/) // the pills exist once
  })

  it('the chosen pill is blue and carries no tick in its name (03.11.2026: the tick sits in the name; make it blue instead)', () => {
    expect(chooser).toMatch(/\$\{on \? ' bp3-intent-primary' : ''\}/)
    expect(chooser).not.toMatch(/bp3-icon-tick/)
    expect(chooser).not.toMatch(/bp3-active/)
  })

  // 20.11.2026: the lists are managed through ONE button in every window (OligoListsButton, its menu the shared OligoTablePicker); the chooser shows it beside the pills
  it('a list can be added to the shared set from the window while lists are loaded (through the one oligo-lists button, one definition)', () => {
    expect(chooser).toMatch(/import OligoListsButton from '\.\.\/\.\.\/workspace\/OligoListsButton'/)
    expect(chooser).toMatch(/\{standalone && <OligoListsButton api=\{tables\} [^\n]*\/>\}/)
    expect(chooser).toMatch(/return standalone \? <OligoListsButton api=\{tables\} \/> : null/)
    const button = readFileSync(join(__dirname, '../../workspace/OligoListsButton.tsx'), 'utf8')
    expect(button).toMatch(/<OligoTablePicker api=\{api\} \/>/) // the menu IS the shared picker, not a copy
    const picker = readFileSync(join(__dirname, '../../workspace/OligoTablePicker.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(picker.match(/\n\s+Add folder…\n\s+<\/button>/g)?.length).toBe(1) // the button exists once
  })

  it('Number oligos is a primary button too, and the oligos go to the list that was chosen', () => {
    expect(src).toMatch(/className=\{primaryButton\} onClick=\{numberOligos\}/)
    // what the buttons do moved to oligoListActions.ts on 12.11.2026 (tested there by running it: oligoListActions.test.ts); the view hands the CHOSEN list to both
    expect(src).toMatch(/numberNewOligos\(\{ chosen: chosen!, refreshFiles: tables\.refreshFiles, newOligos, rename: onRenamePrimer \}\)/)
    // (the name-clash check reads the names the oligos are WRITTEN under, `newOligos`: the call no longer hands over the plan's own list of oligos, package 6 cui1-05)
    expect(src).toMatch(/addNewOligosToList\(\{ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos \}\)/)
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

    it('Number oligos, Copy and Add to oligo tables are blue buttons next to the title, with the labels of Custom cloning', () => {
      expect(design).toMatch(/const primaryButton = 'bp3-button bp3-small bp3-intent-primary'/)
      expect(design).toMatch(/className=\{primaryButton\} onClick=\{numberOligos\}/)
      expect(design).toMatch(/className=\{primaryButton\} onClick=\{\(\) => void copyOligos\(\)\}/)
      expect(design).toMatch(/className=\{primaryButton\} onClick=\{addToTables\}/)
      for (const label of ['Number oligos', 'Copy', 'Add to oligo tables']) expect(design).toMatch(new RegExp(`\\n\\s+${label}\\n\\s+</button>`))
      const header = design.slice(design.indexOf('Primers for the selection'), design.indexOf('Add to oligo tables\n'))
      expect(header).not.toMatch(/flex: 1 \}\} \/>/)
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
