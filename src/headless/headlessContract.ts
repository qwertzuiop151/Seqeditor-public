// The contract of the headless harness: the version of its request and response forms, the answer every call returns, the errors that decide the exit code, and the small shape
// language in which every operation states the form of its request and of its result. The same shapes are checked at run time (a request is refused with its field named, an answer
// of the operations is compared with them by the contract gate), so the form an agent reads from `info` is the form the code has.
//
// Nothing here imports the app: this file is the part of the harness that a consumer may rely on to keep its shape. HEADLESS_API_VERSION rises whenever the request form or the
// response form of ANY existing operation changes in any way (a field removed, renamed, retyped, newly required or added); a new operation does not raise it.

/** The version of the forms below. A change of the request or result form of an operation raises it. */
export const HEADLESS_API_VERSION = 1

/** The exit codes of the command line. */
export const EXIT_OK = 0
/** The request was understood and the answer is "no": no plan, a file that is no construct, a check that failed. */
export const EXIT_NO_RESULT = 1
/** The request is not a valid request (unknown operation, missing or unknown field, wrong type, file not found). */
export const EXIT_BAD_REQUEST = 2
/** The harness itself stopped (an exception that is neither of the above). */
export const EXIT_CRASH = 3

/** The kinds of error that mean a wrong request (exit code 2). */
export type BadRequestKind = 'bad-request' | 'unknown-operation' | 'file-not-found' | 'invalid-json' | 'unknown-field' | 'wrong-type'

/** The request is wrong: the operation could not even start. Exit code 2. */
export class BadRequestError extends Error {
  readonly kind: BadRequestKind
  constructor(message: string, kind: BadRequestKind = 'bad-request') {
    super(message)
    this.name = 'BadRequestError'
    this.kind = kind
  }
}

/** The request is right and the answer is "no" (no plan exists, the file holds no construct, ...). Exit code 1. */
export class NoResultError extends Error {
  readonly kind: string
  readonly details?: unknown
  constructor(kind: string, message: string, details?: unknown) {
    super(message)
    this.name = 'NoResultError'
    this.kind = kind
    this.details = details
  }
}

/**
 * A shape is a description of a JSON value:
 *  - a primitive name: 'string', 'number', 'integer', 'boolean', 'null', 'any'; a union of them with '|' ('string|null'); 'enum:a,b,c' for one of the listed strings;
 *  - [shape]: an array whose elements all have the shape;
 *  - { key: shape, 'key?': shape, '*': shape }: an object. A key ending in '?' may be absent. The key '*' gives the shape of every other key (a dictionary); without it, no other key is allowed.
 */
export type Shape = string | [Shape] | { [key: string]: Shape }

const PRIMITIVES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'any'])

function describeValue(v: unknown): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number'
  return typeof v
}

function matchesPrimitive(v: unknown, name: string): boolean {
  switch (name) {
    case 'any':
      return true
    case 'string':
      return typeof v === 'string'
    case 'number':
      return typeof v === 'number' && Number.isFinite(v)
    case 'integer':
      return typeof v === 'number' && Number.isInteger(v)
    case 'boolean':
      return typeof v === 'boolean'
    case 'null':
      return v === null
    default:
      return false
  }
}

/** Every difference between `value` and `shape`, as sentences that name the path ("request.constructs[1].file: expected string, got number"). Empty = the value has the shape. */
export function violationsOfShape(value: unknown, shape: Shape, path: string): string[] {
  if (typeof shape === 'string') {
    if (shape.startsWith('enum:')) {
      const allowed = shape.slice(5).split(',')
      return typeof value === 'string' && allowed.includes(value) ? [] : [`${path}: expected one of ${allowed.join(', ')}, got ${typeof value === 'string' ? JSON.stringify(value) : describeValue(value)}`]
    }
    const alternatives = shape.split('|')
    if (alternatives.some((a) => !PRIMITIVES.has(a))) throw new Error(`the shape "${shape}" is not a valid shape`)
    return alternatives.some((a) => matchesPrimitive(value, a)) ? [] : [`${path}: expected ${shape}, got ${describeValue(value)}`]
  }
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return [`${path}: expected an array, got ${describeValue(value)}`]
    return value.flatMap((item, i) => violationsOfShape(item, shape[0], `${path}[${i}]`))
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [`${path}: expected an object, got ${describeValue(value)}`]
  const record = value as Record<string, unknown>
  const out: string[] = []
  const named = new Set<string>()
  for (const [rawKey, sub] of Object.entries(shape)) {
    if (rawKey === '*') continue
    const optional = rawKey.endsWith('?')
    const key = optional ? rawKey.slice(0, -1) : rawKey
    named.add(key)
    if (!(key in record) || record[key] === undefined) {
      if (!optional) out.push(`${path}.${key}: required, missing`)
      continue
    }
    out.push(...violationsOfShape(record[key], sub, `${path}.${key}`))
  }
  for (const key of Object.keys(record)) {
    if (named.has(key) || record[key] === undefined) continue
    if ('*' in shape) out.push(...violationsOfShape(record[key], shape['*'], `${path}.${key}`))
    else out.push(`${path}.${key}: not a field of this form`)
  }
  return out
}

/** One operation of the harness: its name, what it does, the form of its request and of its result, an example request, and the function. */
export interface HeadlessOperation {
  name: string
  /** One sentence: what the operation does (subject, verb, result). */
  summary: string
  /** false for the operations whose result form follows the code of the app and is not covered by the contract (`call`). */
  stable: boolean
  /** The form of the request. A request with a field outside it is refused. */
  request: Shape
  /** The form of `result`. */
  response: Shape
  /** A valid request, in the paths of the repository's own fixtures. */
  example: unknown
  /** Extra sentences an agent needs: units, coordinate conventions, defaults, what the operation does not do. */
  notes: string[]
  run: (request: any) => Promise<unknown> | unknown
}

export interface ErrorBody {
  kind: string
  message: string
  details?: unknown
}

export type HeadlessAnswer = { apiVersion: number; operation: string; ok: true; result: unknown; stable?: false } | { apiVersion: number; operation: string; ok: false; error: ErrorBody }

export const answerOk = (operation: string, result: unknown, stable = true): HeadlessAnswer => ({ apiVersion: HEADLESS_API_VERSION, operation, ok: true, result, ...(stable ? {} : { stable: false as const }) })
export const answerError = (operation: string, error: ErrorBody): HeadlessAnswer => ({ apiVersion: HEADLESS_API_VERSION, operation, ok: false, error })

/** The exit code of an answer: 0 for ok, else by the kind of the error. */
export function exitCodeOf(answer: HeadlessAnswer): number {
  if (answer.ok) return EXIT_OK
  if (answer.error.kind === 'crash') return EXIT_CRASH
  return BAD_REQUEST_KINDS.has(answer.error.kind) ? EXIT_BAD_REQUEST : EXIT_NO_RESULT
}

/** The error kinds that mean a wrong request (exit code 2). Every other kind except 'crash' is a "no" to a right request (exit code 1). */
export const BAD_REQUEST_KINDS: ReadonlySet<string> = new Set<BadRequestKind>(['bad-request', 'unknown-operation', 'file-not-found', 'invalid-json', 'unknown-field', 'wrong-type'])
