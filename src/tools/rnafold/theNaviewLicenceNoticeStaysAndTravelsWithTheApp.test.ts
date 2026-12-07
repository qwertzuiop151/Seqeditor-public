// The terms of NAVIEW (copyright 1988 R. Bruccoleri, the program behind the structure drawing of RNAplot and the RNAfold web server) allow a copy only
// for non-commercial purposes, with credit, with the copyright notice, and with the notice that the copying is by permission of the copyright holder.
// So: the port keeps that notice verbatim in its own file (a licence notice is exempt from the rule that code comments carry no names or quotations),
// the notices file and the README name the file as the one exception to the MIT licence, and the package script puts the notices file next to the
// exe, because the bundle keeps no comment of any source file.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..', '..', '..')
/** A file's text with line endings unified and comment or quote markers and line breaks flattened, so a notice can be found wherever it wraps. */
const flat = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n').replace(/^\s*(\/\/|>)\s?/gm, '').replace(/\s+/g, ' ')

const NOTICE_LINES = [
  'Copyright (c) 1988 Robert E. Bruccoleri',
  'is permitted provided that the copies are not made for commercial purposes, appropriate credit for the use of the software is given, this copyright notice appears, and notice is given that the copying is by permission of Robert E. Bruccoleri. Any other copying requires specific permission.',
  'R. Bruccoleri and G. Heinrich, Computer Applications in the Biosciences, 4, 167-173 (1988)',
]

describe('the NAVIEW licence notice', () => {
  it('stands verbatim in the file of the port, with the statement that this copy is made by permission and is not under the MIT licence', () => {
    const file = flat('src/tools/rnafold/naviewLayout.ts')
    for (const line of NOTICE_LINES) expect(file, line).toContain(line)
    expect(file).toContain('this copy of NAVIEW is made by permission of Robert E. Bruccoleri')
    expect(file).toContain('NOT covered by the MIT licence')
    expect(file).toContain('non-commercial purposes only')
  })

  it('stands verbatim in THIRD-PARTY-NOTICES.md as the exception to the MIT licence, and the ViennaRNA credit names the algorithms', () => {
    const notices = flat('THIRD-PARTY-NOTICES.md')
    for (const line of NOTICE_LINES) expect(notices, line).toContain(line)
    expect(notices).toContain('RNA structure drawing: NAVIEW (not under the MIT License)')
    expect(notices).toContain('src/tools/rnafold/naviewLayout.ts')
    expect(notices).toContain("SeqEditor's copy of NAVIEW is made by permission of Robert E. Bruccoleri")
    expect(notices).toContain('One file of SeqEditor\'s own source tree is not covered by the MIT License')
    expect(notices).toContain('Institute for Theoretical Chemistry')
    expect(notices).toContain('partition function')
  })

  it('is named in the README beside the MIT licence', () => {
    expect(flat('README.md')).toMatch(/MIT[\s\S]{0,200}except[\s\S]{0,100}NAVIEW[\s\S]{0,200}non-commercial/)
  })

  it('travels with the app: the package script, which the release workflow runs as well, copies the notices file next to the exe', () => {
    const script = readFileSync(join(ROOT, 'scripts', 'package-electron-manual.sh'), 'utf8')
    expect(script).toMatch(/cp THIRD-PARTY-NOTICES\.md "\$OUT\/THIRD-PARTY-NOTICES\.md"/)
    // the Electron runtime brings a LICENSE of its own into the same folder: SeqEditor's own must not overwrite it
    expect(script).toMatch(/cp LICENSE "\$OUT\/LICENSE-SeqEditor\.txt"/)
    expect(script).not.toMatch(/cp LICENSE "\$OUT\/LICENSE"/)
  })
})
