// Serves the alignment spike's fixtures at /spike-align/* during `npm run dev` ONLY.
//
// They used to live in public/, which works — and quietly copies 3 MB of .ab1 test data into every
// packaged exe, because Vite copies publicDir wholesale into the build. A dev-only middleware keeps
// the files where they belong (dev/align-spike/fixtures/) and out of the product.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, ViteDevServer } from 'vite'

const ROOT = join(process.cwd(), 'dev', 'align-spike', 'fixtures')
const PREFIX = '/spike-align/'

export function spikeFixtures(): Plugin {
  return {
    name: 'seqeditor-spike-fixtures',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = (req.url || '').split('?')[0]
        if (!url.startsWith(PREFIX)) return next()
        // Reject anything that tries to climb out of the fixture directory.
        const rel = decodeURIComponent(url.slice(PREFIX.length))
        const file = normalize(join(ROOT, rel))
        if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404
          res.end(`spike fixture not found: ${rel}`)
          return
        }
        res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
  }
}
