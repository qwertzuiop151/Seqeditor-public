// Zero-dependency static file server for the built `dist/` — pure Node, no npm needed.
// Bundled into the delivery zip as `serve.js` so a locked-down machine (no npm/git/internet,
// only portable Node) can run SeqEditor. See docs/agent-context/institute-machine-setup.md.
// Usage:  node serve.js     then open  http://localhost:8000
const http = require('http'), fs = require('fs'), path = require('path')
const root = __dirname, port = 8000
const types = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.map':'application/json',
  '.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.ico':'image/x-icon',
  '.png':'image/png','.jpg':'image/jpeg','.gif':'image/gif','.wasm':'application/wasm' }
http.createServer((req, res) => {
  // A malformed escape (/%E0) makes decodeURIComponent throw; uncaught in this listener it ended the process.
  let p
  try { p = decodeURIComponent(req.url.split('?')[0]) } catch { res.writeHead(400); return res.end('bad request') }
  if (p === '/') p = '/index.html'
  const f = path.join(root, p)
  if (!f.startsWith(root)) { res.writeHead(403); return res.end('forbidden') }
  fs.readFile(f, (e, data) => {
    if (e) { // fall back to index.html so the app still boots
      return fs.readFile(path.join(root, 'index.html'), (e2, idx) => {
        if (e2) { res.writeHead(404); return res.end('not found') }
        res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(idx)
      })
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' })
    res.end(data)
  })
}).listen(port, () => console.log('SeqEditor is running -> open  http://localhost:' + port + '  in Chrome'))
