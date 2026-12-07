#!/usr/bin/env node
// Runs the logic of SeqEditor without a window: one command, `node scripts/seqeditor-headless.mjs <operation> <request.json | -> [--text]`, and the same operations as a library
// (`import { loadHeadless } from '<repository>/scripts/seqeditor-headless.mjs'`). No flag is needed: Node strips the types of the .ts files itself (from 22.18 on) and this file registers
// the one thing it does not do, the resolution of the extensionless relative imports of the repository (dev/node-ts/ts-ext-resolver.mjs). See src/headless/SeqEditor_Headless-Harness_README.md for the operations.
import { realpathSync } from 'node:fs'
import { register } from 'node:module'
import { fileURLToPath } from 'node:url'

let loaded = null

/**
 * Prepares the runtime and returns the library face: { runOperation, operations, HEADLESS_API_VERSION, exitCodeOf }. Safe to call twice.
 * It installs stand-ins for the browser in the global scope of the process (window, document, FileReader, an empty in-memory localStorage), which the parser of the app reads at import time:
 * use a process of its own where that matters. `quietWarnings` (the command line sets it) drops Node's notice about type stripping from stderr and leaves every other warning.
 */
export async function loadHeadless({ quietWarnings = false } = {}) {
  if (loaded) return loaded
  if (quietWarnings) {
    // Node reports the use of its type stripping as a warning on stderr (22.18 to 24.2); the answer on stdout is unaffected, and the notice is no news to a server.
    const warn = (w) => {
      if (w?.name === 'ExperimentalWarning' && /type stripping|module\.register|--experimental-strip-types/i.test(String(w.message))) return
      process.stderr.write(`${w?.name ?? 'Warning'}: ${w?.message ?? w}` + String.fromCharCode(10))
    }
    process.removeAllListeners('warning')
    process.on('warning', warn)
  }
  register('./seqeditor-headless-module-hooks.mjs', import.meta.url)
  const environment = await import('../src/headless/headlessEnvironment.ts')
  environment.installHeadlessEnvironment()
  const api = await import('../src/headless/headlessApi.ts')
  loaded = api
  return api
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
if (isMain) {
  try {
    await loadHeadless({ quietWarnings: true })
    const { main } = await import('../src/headless/headlessCli.ts')
    const code = await main(process.argv.slice(2))
    process.exit(code)
  } catch (e) {
    const { HEADLESS_API_VERSION } = await import('../src/headless/headlessContract.ts')
    const answer = { apiVersion: HEADLESS_API_VERSION, operation: process.argv[2] ?? '', ok: false, error: { kind: 'crash', message: e instanceof Error ? e.message : String(e) } }
    process.stdout.write(JSON.stringify(answer, null, 2) + '\n')
    process.exit(3)
  }
}
