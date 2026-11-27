// The editor engine is SeqEditor's own fork of OVE since 2026-10-26 (vendor/ove/FORK.md): the published 0.8.42 bundle with our
// changes in its source, no npm package and no patch file. These checks keep it that way.
//
// - The app resolves `@teselagen/ove` to the fork (a `file:` dependency, so node_modules/@teselagen/ove is a link to vendor/ove).
//   A version range here would quietly fetch the published package again, without any of our changes.
// - No patch file for OVE: a patch next to a fork would be a second place stating the same change, and patch-package applying it to
//   a link would rewrite the fork's source on every install.
// - The bundle has LF line ends (as published). Windows' core.autocrlf would otherwise check it out with CRLF, and the guards that
//   extract functions from it (originWrapDrag.test.ts and others) look for LF; .gitattributes marks the folder -text.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const fork = resolve(root, 'vendor/ove')

describe('the OVE fork is what the app loads', () => {
  it('package.json takes @teselagen/ove from vendor/ove', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    expect(pkg.dependencies['@teselagen/ove']).toBe('file:vendor/ove')
  })
  it('node_modules/@teselagen/ove IS the fork (where node_modules exists)', () => {
    const installed = resolve(root, 'node_modules/@teselagen/ove')
    if (!existsSync(installed)) return // dependency-free checkout
    expect(realpathSync(installed).toLowerCase()).toBe(realpathSync(fork).toLowerCase())
  })
  it('there is no patch file for OVE any more', () => {
    expect(readdirSync(resolve(root, 'patches')).filter((f) => f.startsWith('@teselagen+ove+'))).toEqual([])
  })
  it('the bundle carries our changes and has LF line ends', () => {
    const js = readFileSync(resolve(fork, 'index.es.js'), 'utf8')
    expect((js.match(/SeqEditor patch|SEQEDITOR PATCH/gi) || []).length).toBeGreaterThan(40)
    expect(js.includes('\r')).toBe(false)
    expect(readFileSync(resolve(root, '.gitattributes'), 'utf8')).toMatch(/^vendor\/ove\/\*\* -text$/m)
  })
})
