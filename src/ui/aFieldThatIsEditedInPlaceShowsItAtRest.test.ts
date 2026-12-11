// A project rule: whatever can be edited looks editable. `index.css` draws ONE look for every field (a frame); `field-bare` opts out of it for text that is edited in place, and only the Designer may use it, where the title
// shows its frame on hover and in focus (`design-title-field`, designTitleLooksEditable.test.ts) and the name of a block is a field only while it is edited. Found 10.12.2026: the name of a part in the card of Custom
// cloning was a bare field (nothing showed that it can be typed in).
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const SRC = path.join(__dirname, '..')

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return sources(p)
    return /\.tsx$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : []
  })
}

it('no window outside the Designer opts a field out of the one look of a field', () => {
  const offenders = sources(SRC)
    .filter((f) => !f.includes(`${path.sep}designer${path.sep}`))
    .filter((f) => /className=["'{`][^"'`}]*\bfield-bare\b/.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(SRC, f))
  expect(offenders).toEqual([])
})

it('the name of a part in the card of Custom cloning is a field with the frame of every field', () => {
  const src = fs.readFileSync(path.join(SRC, 'tools', 'cloning', 'PartsColumn.tsx'), 'utf8')
  const field = src.slice(src.indexOf('aria-label={`Name of part'), src.indexOf('aria-label={`Name of part') + 400)
  const open = src.lastIndexOf('<input', src.indexOf('aria-label={`Name of part'))
  expect(src.slice(open, src.indexOf('aria-label={`Name of part'))).toContain('className="bp3-input bp3-small"')
  expect(field).not.toContain('field-bare')
})
