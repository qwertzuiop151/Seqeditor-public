// `info`: what an agent needs to use the harness without reading its source: the version of the forms, the version of the app, the runtime, every operation with its sentence, its request
// and result forms and an example, and the conventions that hold for all of them.
import { readFileSync } from 'node:fs'
import { EXIT_BAD_REQUEST, EXIT_CRASH, EXIT_NO_RESULT, EXIT_OK, HEADLESS_API_VERSION, type HeadlessOperation, type Shape } from './headlessContract'

const SHAPE_OF_AN_OPERATION: Shape = {
  name: 'string',
  summary: 'string',
  stable: 'boolean',
  request: 'any',
  response: 'any',
  example: 'any',
  notes: ['string'],
}

const REPOSITORY_ROOT = new URL('../../', import.meta.url)

/** The version of the app these modules belong to (the version of its package.json). */
export function appVersion(): string {
  try {
    return JSON.parse(readFileSync(new URL('package.json', REPOSITORY_ROOT), 'utf8')).version as string
  } catch {
    return 'unknown'
  }
}

export function makeInfoOperation(list: () => readonly HeadlessOperation[]): HeadlessOperation {
  return {
    name: 'info',
    summary: 'Names the version of the request and result forms, the version of the app, the runtime, and every operation with its request form, its result form and an example.',
    stable: true,
    request: {},
    response: {
      apiVersion: 'integer',
      appVersion: 'string',
      nodeVersion: 'string',
      operations: [SHAPE_OF_AN_OPERATION],
      exitCodes: { '*': 'string' },
      conventions: ['string'],
    },
    example: {},
    notes: ['Every operation answers { apiVersion, operation, ok, result | error }. A request form lists the fields of the request; a key ending in ? may be absent; a field outside the form is refused.'],
    run() {
      return {
        apiVersion: HEADLESS_API_VERSION,
        appVersion: appVersion(),
        nodeVersion: process.versions.node,
        operations: list().map((o) => ({ name: o.name, summary: o.summary, stable: o.stable, request: o.request, response: o.response, example: o.example, notes: o.notes })),
        exitCodes: {
          [EXIT_OK]: 'ok',
          [EXIT_NO_RESULT]: 'the request was right and the answer is "no" (no plan, a file that is no construct, a failed check)',
          [EXIT_BAD_REQUEST]: 'the request is wrong (unknown operation, missing or unknown field, wrong type, file not found)',
          [EXIT_CRASH]: 'the harness stopped on an exception of its own',
        },
        conventions: [
          'Positions are 1-based and inclusive. A range of a ring with end below start crosses the origin.',
          'A relative path is read from the folder the command was started in. A module path of "call" and "exports" is relative to the repository root.',
          'A file opens as the app opens it: a ring, whatever its header says, unless the request gives "circular".',
          'The harness writes nothing but its answer (the one exception: the file a request names with "outFile" in gel); it reads only the files a request names, the repository and its installed packages.',
          'The shapes: a string names a type (string, number, integer, boolean, null, any, a|b, enum:x,y); [s] is a list of s; an object lists its fields, a key ending in ? is optional, "*" stands for any other key.',
        ],
      }
    },
  }
}
