// Module hooks the headless harness registers (scripts/seqeditor-headless.mjs): the resolution of extensionless relative imports (dev/node-ts/ts-ext-resolver.mjs, unchanged) and the
// reading of a `.json` import without the import attribute that Node asks for and the bundler of the app does not (`import table from './tables/x.json'`).
export { resolve } from '../dev/node-ts/ts-ext-resolver.mjs'

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && !context.importAttributes?.type) {
    return nextLoad(url, { ...context, importAttributes: { ...context.importAttributes, type: 'json' } })
  }
  return nextLoad(url, context)
}
