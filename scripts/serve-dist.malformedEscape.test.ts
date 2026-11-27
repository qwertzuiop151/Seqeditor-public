// The static server shipped as serve.js answers a URL with a malformed percent escape with 400 instead of dying.
//
// Whole-app review packet 3, tools-misc-electron-main-scripts-06: decodeURIComponent threw URIError inside the request listener,
// uncaught, and the Node process exited. The REAL script is loaded with an `http` whose createServer only captures the listener.
import Module, { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const require_ = createRequire(import.meta.url)
type Listener = (req: { url: string }, res: { writeHead(s: number, h?: unknown): void; end(b?: unknown): void }) => void

function loadServer(): Listener {
  let listener: Listener | null = null
  const M = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
  const original = M._load
  M._load = function (this: unknown, request: string, ...rest: unknown[]) {
    if (request === 'http') return { createServer: (fn: Listener) => ((listener = fn), { listen: () => undefined }) }
    return original.call(this, request, ...rest)
  }
  const path = resolve(__dirname, 'serve-dist.cjs')
  delete require_.cache[path]
  try {
    require_(path)
  } finally {
    M._load = original
  }
  return listener!
}

function call(listener: Listener, url: string): Promise<number> {
  return new Promise((done) => {
    const res = { status: 0, writeHead(s: number) { this.status = s }, end() { done(this.status) } }
    listener({ url }, res)
  })
}

describe('serve.js request handling', () => {
  it('answers /%E0 with 400 and does not throw', async () => {
    const listener = loadServer()
    expect(() => void call(listener, '/%E0')).not.toThrow()
    expect(await call(listener, '/%E0')).toBe(400)
  })

  it('control: a well-formed URL is answered (the app or its index page)', async () => {
    const listener = loadServer()
    expect([200, 404]).toContain(await call(listener, '/index.html?x=1'))
  })
})
