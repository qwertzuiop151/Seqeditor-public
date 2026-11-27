// Drift guard for the Ctrl+B patch: "Rotate to caret" did nothing, silently, on a linear construct and while a range was marked (no caret). The
// editor blocks the command with a reason that only a menu tooltip ever showed. The fork words the reasons for the user, names a linear construct
// before the caret (placing a caret does not help there), and lets a command opt in to say its reason when its KEY is pressed. The editor is a
// class component the node environment cannot mount: the wiring is read from the source, the behaviour is measured in the packaged build.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const fork = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
const linked = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')

describe.each([
  ['the fork source', fork],
  ['the bundle the app loads', linked],
])('a blocked Ctrl+B says why: %s', (_name, src) => {
  it('the command opts in and its reasons are the user-facing ones, circular before caret', () => {
    expect(src).toMatch(/hotkeyExplainsWhenDisabled: true/)
    const at = src.indexOf('rotateToCaretPosition: {')
    const def = src.slice(at, at + 1400)
    expect(def).toContain('Only a circular construct can be rotated to the caret')
    expect(def).toContain('Place the caret first: the origin moves to the caret')
    expect(def.indexOf('Only a circular construct')).toBeLessThan(def.indexOf('Place the caret first'))
    expect(def).not.toContain('You must first place cursor')
    expect(def).not.toContain('Disabled for Linear Sequences')
  })

  it('the command keeps the flag, and a pressed key of an opted-in command toasts the reason', () => {
    expect(src).toMatch(/"hotkeyProps",\s*"hotkeyExplainsWhenDisabled",/)
    expect(src).toMatch(/commands\[cmdId\]\.hotkeyExplainsWhenDisabled && !commands\[cmdId\]\.isHidden && typeof commands\[cmdId\]\.isDisabled === "string"/)
    expect(src).toMatch(/window\.toastr\.warning\(commands\[cmdId\]\.isDisabled\)/)
  })

  it('no other command opts in (a key that is blocked stays quiet unless it was asked for)', () => {
    expect(src.match(/hotkeyExplainsWhenDisabled: true/g)?.length).toBe(1)
  })
})

describe('the fork documents it', () => {
  it('FORK.md lists the patch', () => {
    expect(readFileSync(resolve(root, 'vendor/ove/FORK.md'), 'utf8')).toMatch(/Ctrl\+B/)
  })
})
