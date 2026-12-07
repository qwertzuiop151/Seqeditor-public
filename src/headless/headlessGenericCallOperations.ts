// The way out for everything that has no operation of its own: `exports` lists what a module of the repository exports, `call` runs one exported function with JSON arguments and returns its
// value as JSON. Both are NOT STABLE: they follow the code of the app as it is in the checkout, which promises no shape for them; the stable operations are the ones the contract covers.
import { readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { BadRequestError, NoResultError, type HeadlessOperation } from './headlessContract'

const REPOSITORY_ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)))

/** A path relative to the repository root, as a full path inside it (never outside it, never inside node_modules). */
function insideRepository(rel: string): string {
  const full = resolve(REPOSITORY_ROOT, rel)
  const within = relative(REPOSITORY_ROOT, full)
  if (within.startsWith('..') || resolve(within) === within || within.split(sep).includes('node_modules')) {
    throw new BadRequestError(`"${rel}" is not a path inside the repository (relative to its root; node_modules is not reachable)`)
  }
  return full
}

async function loadModule(rel: string): Promise<Record<string, unknown>> {
  const full = insideRepository(rel)
  try {
    statSync(full)
  } catch {
    throw new BadRequestError(`module not found: ${rel}`, 'file-not-found')
  }
  try {
    return (await import(pathToFileURL(full).href)) as Record<string, unknown>
  } catch (e) {
    throw new NoResultError('module-not-loadable', `${rel} cannot be loaded without a window: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
  }
}

function kindOf(v: unknown): string {
  if (typeof v === 'function') return /^class\s/.test(Function.prototype.toString.call(v)) ? 'class' : 'function'
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  return typeof v
}

/** A value as JSON: maps and sets as lists, typed arrays as lists, big integers as strings, a cycle or a function as a marker string. */
export function jsonOfValue(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === undefined || value === null) return null
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`
  if (typeof value === 'symbol') return value.toString()
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'object') return value
  if (depth > 40) return '[too deep]'
  if (seen.has(value)) return '[circular]'
  seen.add(value)
  try {
    if (value instanceof Date) return value.toISOString()
    if (value instanceof Error) return { name: value.name, message: value.message }
    if (value instanceof Map) return [...value].map(([k, v]) => [jsonOfValue(k, depth + 1, seen), jsonOfValue(v, depth + 1, seen)])
    if (value instanceof Set) return [...value].map((v) => jsonOfValue(v, depth + 1, seen))
    if (ArrayBuffer.isView(value)) return Array.from(value as unknown as ArrayLike<number>)
    if (Array.isArray(value)) return value.map((v) => jsonOfValue(v, depth + 1, seen))
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = jsonOfValue(v, depth + 1, seen)
    return out
  } finally {
    seen.delete(value)
  }
}

interface ExportsRequest {
  module?: string
  directory?: string
}

export const exportsOperation: HeadlessOperation = {
  name: 'exports',
  summary: 'Lists what a module of the repository exports (name, kind, number of parameters), or the modules of a directory. Not stable: it follows the code in the checkout.',
  stable: false,
  request: { 'module?': 'string', 'directory?': 'string' },
  response: { 'module?': 'string', 'directory?': 'string', exports: [{ name: 'string', kind: 'string', 'parameters?': 'integer' }], modules: ['string'] },
  example: { module: 'src/util/dna.ts' },
  notes: [
    'Give "module" (a path relative to the repository root, such as src/util/dna.ts) or "directory" (such as src/tools/digest). A module that needs a window (a .tsx file, a module that draws) cannot be loaded and is reported as such.',
    '"parameters" is the number of declared parameters of a function, as the language counts them.',
  ],
  async run(req: ExportsRequest) {
    if ((req.module === undefined) === (req.directory === undefined)) throw new BadRequestError('give exactly one of "module" and "directory"')
    if (req.directory !== undefined) {
      const dir = insideRepository(req.directory)
      let names: string[]
      try {
        names = readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isFile() && /\.(ts|tsx|mjs|js)$/.test(e.name) && !/\.test\./.test(e.name) && !e.name.endsWith('.d.ts'))
          .map((e) => e.name)
          .sort()
      } catch {
        throw new BadRequestError(`directory not found: ${req.directory}`, 'file-not-found')
      }
      return { directory: req.directory, exports: [], modules: names.map((n) => join(req.directory as string, n).replace(/\\/g, '/')) }
    }
    const m = await loadModule(req.module as string)
    const exports = Object.entries(m)
      .filter(([k]) => k !== '__esModule')
      .map(([name, v]) => ({ name, kind: kindOf(v), ...(typeof v === 'function' ? { parameters: v.length } : {}) }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return { module: req.module, exports, modules: [] }
  },
}

interface CallRequest {
  module: string
  export: string
  args?: unknown[]
}

export const callOperation: HeadlessOperation = {
  name: 'call',
  summary: 'Runs one exported function of a module of the repository with JSON arguments and returns its value as JSON. Not stable: any function of the app, in the shape the checkout has it.',
  stable: false,
  request: { module: 'string', export: 'string', 'args?': ['any'] },
  response: { module: 'string', export: 'string', kind: 'string', value: 'any' },
  example: { module: 'src/util/dna.ts', export: 'revComp', args: ['GGATCC'] },
  notes: [
    'THIS OPERATION IS NOT STABLE. The answer carries "stable": false. The functions, their parameters and their results are those of the checkout; the contract of the harness covers the named operations and nothing behind this one. Pin the version of the app and look at the source of the function.',
    '"module" is a path relative to the repository root. "export" is the name of the export ("default" for the default export); a function is called with "args" (JSON values, in order), an export that is not a function is returned as it is. A promise is awaited.',
    'The value is returned as JSON: a map as a list of [key, value] pairs, a set and a typed array as lists, a big integer as a string, a function as a marker string, undefined as null. A function that needs a window (a draw, a store) is not reachable.',
    'A function that throws is an error of kind "call-failed" with the message.',
  ],
  async run(req: CallRequest) {
    const m = await loadModule(req.module)
    if (!(req.export in m)) throw new BadRequestError(`"${req.module}" has no export named "${req.export}" (it exports: ${Object.keys(m).filter((k) => k !== '__esModule').sort().join(', ') || 'nothing'})`)
    const target = m[req.export]
    if (typeof target !== 'function') {
      if (req.args?.length) throw new BadRequestError(`"${req.export}" is not a function, so "args" cannot be applied`)
      return { module: req.module, export: req.export, kind: kindOf(target), value: jsonOfValue(target) }
    }
    try {
      const value = await (target as (...a: unknown[]) => unknown)(...(req.args ?? []))
      return { module: req.module, export: req.export, kind: 'function', value: jsonOfValue(value) }
    } catch (e) {
      throw new NoResultError('call-failed', `${req.export} threw: ${e instanceof Error ? e.message : String(e)}`)
    }
  },
}
