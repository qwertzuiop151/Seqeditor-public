// VALID-01 gate: proves the install produced exactly one react@18.3.1 and one
// react-dom@18.3.1 instance (plus redux@4.x, react-redux@8.x), with no nested
// react copy hoisted under @teselagen/ove/node_modules. Run via `npm run verify-single-react`.
//
// Design note (see 01-01-SUMMARY.md "Deviations"): we deliberately do NOT grep
// `npm ls` text output for the word "invalid" or trust its process exit code.
// `npm ls` exits 1 and marks every react/react-dom entry "invalid" whenever ANY
// transitive peerDependency range in the tree doesn't include the resolved
// version — and @teselagen/ove's own bundled @blueprintjs/core@3.x (which OVE
// is expected to hoist, per RESEARCH) declares peer ranges like
// "^15.3.0 || 16 || 17", which react@18.3.1 will always violate. That is a
// stale peer-range complaint, not a duplicate-instance problem, and is
// unavoidable with the exact install sequence RESEARCH prescribes. So instead
// we parse the structured `npm ls --json` dependency tree ourselves and count
// DISTINCT RESOLVED VERSIONS on disk — that is the actual single-instance gate.

import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

const REQUIRED_EXACT = {
  react: '18.3.1',
  'react-dom': '18.3.1',
}
const REQUIRED_MAJOR = {
  redux: '4',
  'react-redux': '8',
}

const problems = []
const fail = (msg) => problems.push(msg)

// 1. Physical duplication check: a nested react copy hoisted under OVE would
//    mean npm's resolver gave up and vendored a second instance.
for (const pkg of ['react', 'react-dom']) {
  const nested = path.join('node_modules', '@teselagen', 'ove', 'node_modules', pkg)
  if (existsSync(nested)) {
    fail(`nested ${pkg} copy found on disk at ${nested} (double-React)`)
  }
}

// 2. Structured resolution check via `npm ls --json`. Note: npm ls exits 1
//    whenever it prints ANY "invalid" peer-range annotation, but still writes
//    clean JSON to stdout — so we read stdout regardless of exit code and
//    ignore the exit code itself.
let stdout = ''
try {
  stdout = execSync('npm ls react react-dom redux react-redux --all --json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
} catch (err) {
  stdout = err.stdout ? err.stdout.toString() : ''
}

let tree
try {
  tree = JSON.parse(stdout)
} catch {
  console.error('FAIL: could not parse `npm ls --json` output')
  console.error(stdout)
  process.exit(1)
}

const versionsSeen = { react: new Set(), 'react-dom': new Set(), redux: new Set(), 'react-redux': new Set() }
function walk(node) {
  if (!node || typeof node !== 'object') return
  for (const [name, dep] of Object.entries(node.dependencies || {})) {
    if (versionsSeen[name] && dep.version) versionsSeen[name].add(dep.version)
    walk(dep)
  }
}
walk(tree)

for (const [pkg, versions] of Object.entries(versionsSeen)) {
  if (versions.size === 0) fail(`${pkg} not found anywhere in the dependency tree`)
  if (versions.size > 1) fail(`${pkg} resolved to MULTIPLE versions: ${[...versions].join(', ')} (double-instance)`)
}

for (const [pkg, required] of Object.entries(REQUIRED_EXACT)) {
  const [version] = versionsSeen[pkg]
  if (version && version !== required) fail(`${pkg}@${version} found, expected exactly ${required}`)
  if (version && version.startsWith('19.')) fail(`${pkg}@19 present (${version}) — Vite scaffold default was not overridden`)
}

for (const [pkg, majorRequired] of Object.entries(REQUIRED_MAJOR)) {
  const [version] = versionsSeen[pkg]
  if (version && !version.startsWith(`${majorRequired}.`)) {
    fail(`${pkg}@${version} found, expected ${majorRequired}.x`)
  }
}

if (problems.length > 0) {
  console.error('verify-single-react: FAIL\n')
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

console.log('verify-single-react: PASS')
console.log(`  react:        ${[...versionsSeen.react][0]}`)
console.log(`  react-dom:    ${[...versionsSeen['react-dom']][0]}`)
console.log(`  redux:        ${[...versionsSeen.redux][0]}`)
console.log(`  react-redux:  ${[...versionsSeen['react-redux']][0]}`)
process.exit(0)
