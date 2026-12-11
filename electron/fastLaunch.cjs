// Fast-launch helpers for SeqEditor's Electron main process:
// 1. Local Windows Named Pipe server so the lightweight SeqEditor.exe launcher can forward
//    double-clicked files (or focus requests) to a running instance in ~15 ms without spawning
//    a second Electron process or touching a network share.
// 2. Background unpacked-app staging (--stage-unpacked-dir=<dir>) so the first launch of a new
//    single-file portable exe opens immediately while caching its unpacked runtime locally for
//    near-instant subsequent launches.
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const MAX_PIPE_BYTES = 64 * 1024

/** Sanitize a username into a safe Windows Named Pipe suffix (matches scripts/SeqEditorLauncher.cs). */
function sanitizePipeToken(raw) {
  const s = String(raw || 'user')
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '-' || ch === '_') {
      out += ch
    } else {
      out += '_'
    }
  }
  return out || 'user'
}

/**
 * Determine the Windows Named Pipe path for this session, or null if the fast-open server should
 * stay disabled (non-Windows, --compare, custom --user-data-dir, or --remote-debugging-port
 * without an explicit SEQEDITOR_FAST_OPEN_PIPE override).
 */
function resolveFastOpenPipePath(argv, env = process.env, platform = process.platform, username = null) {
  if (platform !== 'win32') return null
  const override = env && typeof env.SEQEDITOR_FAST_OPEN_PIPE === 'string' ? env.SEQEDITOR_FAST_OPEN_PIPE.trim() : ''
  if (override) {
    return override.startsWith('\\\\.\\pipe\\') ? override : `\\\\.\\pipe\\${override}`
  }
  const args = Array.isArray(argv) ? argv : []
  const isIsolated = args.some((a) =>
    a === '--compare'
    || (typeof a === 'string' && (a.startsWith('--user-data-dir') || a.startsWith('--remote-debugging-port'))),
  )
  if (isIsolated) return null
  let user = username
  if (!user) {
    try {
      user = (env && env.USERNAME) || os.userInfo().username
    } catch {
      user = 'user'
    }
  }
  return `\\\\.\\pipe\\SeqEditor-Open-${sanitizePipeToken(user)}`
}

/**
 * Start a lightweight local Named Pipe server for instant file-open & focus handoff.
 * Returns a handle with `{ pipePath, close() }`, or null when disabled.
 */
function startFastOpenPipeServer({ pipePath, version, onOpenPaths, onFocus }) {
  if (!pipePath) return null
  const server = net.createServer((socket) => {
    socket.setTimeout(2000)
    socket.on('timeout', () => socket.destroy())
    socket.on('error', () => { /* client closed early */ })

    let buf = ''
    let handled = false
    const respond = (payload) => {
      if (handled) return
      handled = true
      try {
        socket.end(JSON.stringify(payload) + '\n')
      } catch {
        socket.destroy()
      }
    }

    socket.on('data', (chunk) => {
      if (handled) return
      buf += chunk.toString('utf8')
      if (Buffer.byteLength(buf, 'utf8') > MAX_PIPE_BYTES) {
        respond({ ok: false, error: 'payload too large' })
        return
      }
      const nl = buf.indexOf('\n')
      if (nl < 0) return
      const line = buf.slice(0, nl).trim()
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        respond({ ok: false, error: 'invalid json' })
        return
      }

      const action = msg && typeof msg.action === 'string' ? msg.action : ''
      if (action === 'ping') {
        respond({ ok: true, version })
        return
      }
      if (action === 'focus') {
        try {
          if (typeof onFocus === 'function') onFocus()
          respond({ ok: true, version })
        } catch (err) {
          respond({ ok: false, error: err && err.message ? err.message : String(err) })
        }
        return
      }
      if (action === 'open') {
        try {
          const paths = Array.isArray(msg.paths) ? msg.paths.filter((p) => typeof p === 'string' && p.length > 0) : []
          if (typeof onFocus === 'function') onFocus()
          if (paths.length > 0 && typeof onOpenPaths === 'function') onOpenPaths(paths)
          respond({ ok: true, version, count: paths.length })
        } catch (err) {
          respond({ ok: false, error: err && err.message ? err.message : String(err) })
        }
        return
      }
      respond({ ok: false, error: 'unknown action' })
    })
  })

  // Never let a busy/stale pipe stop the app from starting.
  server.on('error', () => { /* ignore */ })
  try {
    server.listen(pipePath)
  } catch {
    return null
  }

  return {
    pipePath,
    close() {
      try {
        server.close()
      } catch {
        // ignore
      }
    },
  }
}

/** Extract --stage-unpacked-dir=<path> from argv, or null if absent. */
function parseStageUnpackedDir(argv) {
  const args = Array.isArray(argv) ? argv : []
  const prefix = '--stage-unpacked-dir='
  for (const a of args) {
    if (typeof a === 'string' && a.startsWith(prefix)) {
      const val = a.slice(prefix.length).trim()
      if (val) return path.resolve(val)
    }
  }
  return null
}

/** True when `targetDir` lives inside `%LOCALAPPDATA%\SeqEditor-Local\app\`. */
function isAllowedStageTarget(targetDir, env = process.env) {
  if (!targetDir) return false
  if (env && env.SEQEDITOR_ALLOW_ANY_STAGE_DIR === '1') return true
  const localAppData = env && env.LOCALAPPDATA ? env.LOCALAPPDATA : ''
  if (!localAppData) return false
  const allowedRoot = path.resolve(localAppData, 'SeqEditor-Local', 'app')
  const resolved = path.resolve(targetDir)
  const rel = path.relative(allowedRoot, resolved)
  return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * Copy the currently running packaged Electron app directory (`sourceDir`) into `targetDir`
 * via a sibling temp directory and atomic rename, then drop a `.ready` marker.
 * Safe against concurrent launches and never throws out to callers.
 */
async function stageUnpackedApp({ sourceDir, targetDir, version, env = process.env }) {
  if (!sourceDir || !targetDir) return { staged: false, reason: 'missing-args' }
  if (!isAllowedStageTarget(targetDir, env)) return { staged: false, reason: 'disallowed-target' }

  const readyPath = path.join(targetDir, '.ready')
  try {
    await fs.promises.access(readyPath)
    return { staged: false, reason: 'already-ready' }
  } catch {
    // not staged yet
  }

  const srcExe = path.join(sourceDir, 'SeqEditor.exe')
  const srcMain = path.join(sourceDir, 'resources', 'app', 'electron', 'main.cjs')
  try {
    await fs.promises.access(srcExe)
    await fs.promises.access(srcMain)
  } catch {
    return { staged: false, reason: 'not-packaged-app' }
  }

  const parentDir = path.dirname(targetDir)
  await fs.promises.mkdir(parentDir, { recursive: true })
  const tmpDir = `${targetDir}.staging.${process.pid}.${Date.now()}`

  try {
    await fs.promises.cp(sourceDir, tmpDir, { recursive: true, force: true })
    await fs.promises.access(path.join(tmpDir, 'SeqEditor.exe'))
    await fs.promises.access(path.join(tmpDir, 'resources', 'app', 'electron', 'main.cjs'))
    await fs.promises.writeFile(
      path.join(tmpDir, '.ready'),
      JSON.stringify({ version: String(version || ''), stagedAt: new Date().toISOString() }) + '\n',
      'utf8',
    )
    try {
      await fs.promises.rename(tmpDir, targetDir)
    } catch (renameErr) {
      // Another instance may have finished staging at the same instant.
      try {
        await fs.promises.access(readyPath)
        await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
        return { staged: false, reason: 'raced-already-ready' }
      } catch {
        throw renameErr
      }
    }
    return { staged: true, targetDir }
  } catch (err) {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
    return { staged: false, reason: err && err.message ? err.message : String(err) }
  }
}

module.exports = {
  sanitizePipeToken,
  resolveFastOpenPipePath,
  startFastOpenPipeServer,
  parseStageUnpackedDir,
  isAllowedStageTarget,
  stageUnpackedApp,
}
