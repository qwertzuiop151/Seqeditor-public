// The library face of the harness: run one operation with a request object and get the answer object ({ apiVersion, operation, ok, result | error }); the command line is a thin
// shell over `runOperation`. A request is checked against the shape the operation states, the result is checked against the shape it states (an operation that answers with another
// form is a crash of the harness, never a silent drift), every exception becomes an answer, and no stack trace leaves the process unless SEQEDITOR_HEADLESS_DEBUG is set.
import {
  BadRequestError,
  HEADLESS_API_VERSION,
  NoResultError,
  answerError,
  answerOk,
  violationsOfShape,
  type HeadlessAnswer,
  type HeadlessOperation,
} from './headlessContract'
import { OPERATIONS } from './headlessRegistry'

export { HEADLESS_API_VERSION, exitCodeOf } from './headlessContract'
export type { HeadlessAnswer, HeadlessOperation } from './headlessContract'

/** Every operation, in the order `info` lists them. */
export const operations: readonly HeadlessOperation[] = OPERATIONS

export const operationNamed = (name: string): HeadlessOperation | undefined => OPERATIONS.find((o) => o.name === name)

/**
 * Runs one operation. `request` is the parsed JSON of the request (an object; `undefined` for an operation that takes none).
 * Never throws: every failure is an answer with ok false.
 */
export async function runOperation(name: string, request: unknown): Promise<HeadlessAnswer> {
  const op = operationNamed(name)
  if (!op) {
    return answerError(name, { kind: 'unknown-operation', message: `unknown operation "${name}"; the operations are: ${OPERATIONS.map((o) => o.name).join(', ')}` })
  }
  try {
    const given = request === undefined ? {} : request
    const wrong = violationsOfShape(given, op.request, 'request')
    if (wrong.length) {
      const unknownField = wrong.some((w) => w.endsWith('not a field of this form'))
      return answerError(name, { kind: unknownField && wrong.length === 1 ? 'unknown-field' : 'bad-request', message: wrong.slice(0, 8).join('; '), details: { violations: wrong } })
    }
    const result = await op.run(given)
    if (op.stable) {
      const off = violationsOfShape(result, op.response, 'result')
      if (off.length) return answerError(name, { kind: 'crash', message: `the result of "${name}" does not have the form the operation states: ${off.slice(0, 5).join('; ')}`, details: { violations: off } })
    }
    return answerOk(name, result, op.stable)
  } catch (e) {
    if (e instanceof BadRequestError) return answerError(name, { kind: e.kind, message: e.message })
    if (e instanceof NoResultError) return answerError(name, { kind: e.kind, message: e.message, ...(e.details !== undefined ? { details: e.details } : {}) })
    const message = e instanceof Error ? e.message : String(e)
    const debug = process.env.SEQEDITOR_HEADLESS_DEBUG ? { stack: e instanceof Error ? e.stack : undefined } : undefined
    return answerError(name, { kind: 'crash', message, ...(debug ? { details: debug } : {}) })
  }
}

export const apiVersion = HEADLESS_API_VERSION
