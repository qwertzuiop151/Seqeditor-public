// Designer review 29.11.2026, B5: emptying the Name of the edit row left a nameless block (exported as "Box 2"), while the in-block
// rename refused an empty name and kept the old one. Both fields now follow one rule.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { committableName } from './designModel'

describe('a name field never leaves a block without a name', () => {
  it('empty or blank is no name; anything else is taken as typed (spaces inside and at the end stay while typing)', () => {
    expect(committableName('')).toBeNull()
    expect(committableName('   ')).toBeNull()
    expect(committableName('Prrn ')).toBe('Prrn ')
    expect(committableName('aadA')).toBe('aadA')
  })
  it('the edit row commits only a committable name and shows the name in force again when the field is left', () => {
    const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
    const field = src.slice(src.indexOf('function InspectorNameInput'), src.indexOf('// ---- the inspector panel ----'))
    expect(field).toMatch(/const next = committableName\(e\.target\.value\)\s*if \(next !== null\) onName\(next\)/)
    expect(field).toContain('onBlur={() => setDraft(null)}')
    expect(field).toContain('value={draft ?? name}')
    expect(src).not.toContain('onChange={(e) => onPatch({ name: e.target.value }')
  })
  it('the in-block rename uses the same rule', () => {
    const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
    expect(src).toContain('onCommit(committableName(value.trim()) ?? initial)')
  })
})
