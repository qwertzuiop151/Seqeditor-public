// `gel`: the predicted agarose gel of a digest as a standalone HTML page, drawn by the app's own VirtualGel component. A .tsx file cannot be loaded by Node, so the component is compiled with
// the TypeScript of the repository (its `transpileModule`, no bundler) and rendered with react-dom/server; nothing of the picture is drawn here. Needs the `typescript` package, which the
// repository carries as a development dependency.
import { readFileSync, writeFileSync } from 'node:fs'
import { BadRequestError, NoResultError, type HeadlessOperation } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, type ConstructRef } from './headlessConstructModel'
import { pathOfRequest } from './headlessEnvironment'

interface GelRequest {
  lanes?: { label: string; fragments: number[] }[]
  constructs?: ConstructRef[]
  enzymes?: string[]
  seqLength?: number
  title?: string
  outFile?: string
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The VirtualGel component of the app as a function of its props, made without a bundler. */
async function virtualGelRenderer(): Promise<(props: { lanes: { label: string; fragments: number[] }[]; seqLen: number }) => string> {
  let ts: typeof import('typescript')
  try {
    const loaded = (await import('typescript')) as typeof import('typescript') & { default?: typeof import('typescript') }
    ts = loaded.default ?? loaded
  } catch {
    throw new NoResultError('missing-dependency', 'the "gel" operation needs the "typescript" package (a development dependency of the repository: install with a plain "npm ci", or "npm install --no-save typescript")')
  }
  const reactModule = (await import('react')) as unknown as { default?: typeof import('react') }
  const React = (reactModule.default ?? reactModule) as typeof import('react')
  const serverModule = (await import('react-dom/server')) as unknown as { default?: typeof import('react-dom/server') } & typeof import('react-dom/server')
  const renderToStaticMarkup = (serverModule.default ?? serverModule).renderToStaticMarkup
  const comparator = await import('../tools/digest/comparator')
  const source = readFileSync(new URL('../tools/digest/VirtualGel.tsx', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const mod: { exports: { default?: unknown } } = { exports: {} }
  const requireOf = (spec: string): unknown => {
    if (spec === './comparator') return comparator
    if (spec === 'react') return React
    throw new Error(`VirtualGel.tsx imports "${spec}", which the harness does not provide`)
  }
  new Function('module', 'exports', 'require', 'React', js)(mod, mod.exports, requireOf, React)
  const VirtualGel = mod.exports.default as (props: { lanes: { label: string; fragments: number[] }[]; seqLen: number }) => unknown
  if (typeof VirtualGel !== 'function') throw new Error('VirtualGel.tsx has no default export of a component')
  return (props) => renderToStaticMarkup(React.createElement(VirtualGel as never, props as never))
}

export const gelOperation: HeadlessOperation = {
  name: 'gel',
  summary: 'Draws the predicted gel of fragment sizes (lanes and a ladder) with the component of the Digest window and returns it as a standalone HTML page.',
  stable: true,
  request: {
    'lanes?': [{ label: 'string', fragments: ['integer'] }],
    'constructs?': [CONSTRUCT_REF_SHAPE],
    'enzymes?': ['string'],
    'seqLength?': 'integer',
    'title?': 'string',
    'outFile?': 'string',
  },
  response: { title: 'string', laneCount: 'integer', laneLabels: ['string'], width: 'integer', html: 'string', 'file?': 'string' },
  example: { lanes: [{ label: 'EcoRI', fragments: [720, 2480] }, { label: 'EcoRI + BamHI', fragments: [440, 720, 2040] }], title: 'Predicted gel' },
  notes: [
    'Give "lanes" (a label and the fragment sizes in bp of each lane) or "constructs" with "enzymes" (one lane per construct, cut with all of the enzymes, labelled with the construct\'s name).',
    '"seqLength" (bp) sets the top of the size scale: by default the longest construct, or the largest sum of the fragments of a lane. The ladder is the one of the Digest window (GeneRuler 1 kb).',
    '"html" is a complete page with a dark background; the picture is an SVG inside it. With "outFile" the page is also written to that path (the only file the harness writes, and only when asked).',
    'The operation needs the "typescript" package of the repository; without it the answer is an error of kind "missing-dependency".',
  ],
  async run(req: GelRequest) {
    if ((req.lanes === undefined) === (req.constructs === undefined)) throw new BadRequestError('give exactly one of "lanes" and "constructs" (with "enzymes")')
    let lanes: { label: string; fragments: number[] }[]
    let seqLen = req.seqLength ?? 0
    if (req.lanes) {
      lanes = req.lanes
      if (!seqLen) seqLen = Math.max(0, ...lanes.map((l) => l.fragments.reduce((a, b) => a + b, 0)))
    } else {
      if (!req.enzymes?.length) throw new BadRequestError('"constructs" needs "enzymes"')
      const { digestOperation } = await import('./headlessEnzymeAndDigestOperations')
      const digest = (await digestOperation.run({ constructs: req.constructs, enzymes: req.enzymes })) as { results: { name: string; length: number; fragments: number[] }[] }
      lanes = digest.results.map((r) => ({ label: r.name, fragments: r.fragments }))
      if (!seqLen) seqLen = Math.max(...digest.results.map((r) => r.length))
    }
    if (!lanes.length) throw new BadRequestError('there is no lane to draw')
    if (!(seqLen > 0)) throw new BadRequestError('"seqLength" has to be above 0')
    const render = await virtualGelRenderer()
    const svg = render({ lanes, seqLen })
    const width = Number((svg.match(/<svg[^>]*\swidth="(\d+)"/) ?? [])[1]) || 600
    const title = req.title ?? 'Predicted gel'
    // the frame is as wide as the gel, and the title wraps inside that width
    const html = `<!doctype html><meta charset="utf-8">
<style>
  body{margin:0;background:#0d1015;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#cbd6e2}
  .frame{display:inline-block;padding:14px;width:${width}px}
  h1{font-size:13px;font-weight:600;color:#cbd6e2;margin:0 0 8px 2px;letter-spacing:.2px;max-width:${width}px;white-space:normal;overflow-wrap:break-word}
</style>
<div class="frame"><h1>${escapeHtml(title).replace(/\n/g, '<br>')}</h1>${svg}</div>`
    let file: string | undefined
    if (req.outFile) {
      file = pathOfRequest(req.outFile)
      writeFileSync(file, html, 'utf8')
    }
    return { title, laneCount: lanes.length, laneLabels: lanes.map((l) => l.label), width, html, ...(file ? { file: req.outFile } : {}) }
  },
}
