// UI prototype F13 (28.11.2026): without a token the dialog leads with the way that works (Copy to clipboard, blue), the token section
// starts closed, and the attached log is folded under one line.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const src = fs.readFileSync(path.join(__dirname, 'FeedbackDialog.tsx'), 'utf8')

it('the token section starts closed', () => expect(src).toContain('useState(false)'))
it('blue goes to Copy without a token and to Send with one', () => {
  expect(src).toContain("className={canSend ? 'bp3-button' : 'bp3-button bp3-intent-primary'} onClick={copyFallback}")
  expect(src).toContain("className={canSend ? 'bp3-button bp3-intent-primary' : 'bp3-button'} onClick={submit}")
})
it('the diagnostics are folded', () => expect(src).toMatch(/<details[\s\S]*Attached diagnostics/))
