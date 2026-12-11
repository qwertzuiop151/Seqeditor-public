// Tests for electron/fastLaunch.cjs: Named Pipe instant file-open/focus handoff and
// background unpacked-app staging (--stage-unpacked-dir).
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const fastLaunch = require('../../electron/fastLaunch.cjs') as {
  sanitizePipeToken: (raw: string) => string
  resolveFastOpenPipePath: (argv: string[], env?: NodeJS.ProcessEnv, platform?: string, username?: string | null) => string | null
  startFastOpenPipeServer: (opts: {
    pipePath: string | null
    version: string
    onOpenPaths?: (paths: string[]) => void
    onFocus?: () => void
  }) => { pipePath: string; close: () => void } | null
  parseStageUnpackedDir: (argv: string[]) => string | null
  isAllowedStageTarget: (targetDir: string, env?: NodeJS.ProcessEnv) => boolean
  stageUnpackedApp: (opts: {
    sourceDir: string
    targetDir: string
    version: string
    env?: NodeJS.ProcessEnv
  }) => Promise<{ staged: boolean; reason?: string; targetDir?: string }>
}

function sendPipeLine(pipePath: string, line: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(pipePath, () => {
      sock.write(line + '\n', 'utf8')
    })
    let data = ''
    sock.setEncoding('utf8')
    sock.on('data', (chunk) => {
      data += chunk
      const idx = data.indexOf('\n')
      if (idx >= 0) {
        sock.end()
        resolve(data.slice(0, idx))
      }
    })
    sock.on('error', reject)
  })
}

describe('electron/fastLaunch.cjs', () => {
  it('sanitizes pipe tokens and isolates --compare / debug / custom profiles', () => {
    expect(fastLaunch.sanitizePipeToken('lab.user 01')).toBe('lab_user_01')
    expect(fastLaunch.resolveFastOpenPipePath(['exe'], { USERNAME: 'Alex' }, 'win32')).toBe('\\\\.\\pipe\\SeqEditor-Open-Alex')
    expect(fastLaunch.resolveFastOpenPipePath(['exe'], { USERNAME: 'Alex' }, 'linux')).toBeNull()
    expect(fastLaunch.resolveFastOpenPipePath(['exe', '--compare'], { USERNAME: 'Alex' }, 'win32')).toBeNull()
    expect(fastLaunch.resolveFastOpenPipePath(['exe', '--user-data-dir=C:\\tmp'], { USERNAME: 'Alex' }, 'win32')).toBeNull()
    expect(fastLaunch.resolveFastOpenPipePath(['exe', '--remote-debugging-port=9222'], { USERNAME: 'Alex' }, 'win32')).toBeNull()
    expect(
      fastLaunch.resolveFastOpenPipePath(['exe', '--compare'], { SEQEDITOR_FAST_OPEN_PIPE: 'SeqEditor-Test-Pipe' }, 'win32'),
    ).toBe('\\\\.\\pipe\\SeqEditor-Test-Pipe')
  })

  it.skipIf(process.platform !== 'win32')('handles ping, focus, open, and malformed requests over a live Named Pipe', async () => {
    const pipePath = `\\\\.\\pipe\\SeqEditor-Test-${process.pid}-${Date.now()}`
    let focusCount = 0
    const opened: string[][] = []
    const srv = fastLaunch.startFastOpenPipeServer({
      pipePath,
      version: '2.17.31',
      onFocus: () => { focusCount += 1 },
      onOpenPaths: (paths) => { opened.push(paths) },
    })
    expect(srv).not.toBeNull()
    try {
      await new Promise((r) => setTimeout(r, 40))

      const ping = JSON.parse(await sendPipeLine(pipePath, JSON.stringify({ action: 'ping' })))
      expect(ping).toEqual({ ok: true, version: '2.17.31' })

      const focus = JSON.parse(await sendPipeLine(pipePath, JSON.stringify({ action: 'focus' })))
      expect(focus).toEqual({ ok: true, version: '2.17.31' })
      expect(focusCount).toBe(1)

      const open = JSON.parse(await sendPipeLine(pipePath, JSON.stringify({ action: 'open', paths: ['C:\\data\\pUC19.gb'] })))
      expect(open).toEqual({ ok: true, version: '2.17.31', count: 1 })
      expect(focusCount).toBe(2)
      expect(opened).toEqual([['C:\\data\\pUC19.gb']])

      const bad = JSON.parse(await sendPipeLine(pipePath, 'not-json'))
      expect(bad.ok).toBe(false)
    } finally {
      srv?.close()
    }
  })

  it('restricts --stage-unpacked-dir targets to %LOCALAPPDATA%\\SeqEditor-Local\\app', () => {
    const fakeLocal = path.resolve(os.tmpdir(), 'fake-localappdata')
    const env = { LOCALAPPDATA: fakeLocal }
    const allowed = path.join(fakeLocal, 'SeqEditor-Local', 'app', 'SeqEditor-2.17.31_100_200')
    const outside = path.join(fakeLocal, 'OtherApp', 'app')
    const traversal = path.join(fakeLocal, 'SeqEditor-Local', 'app', '..', 'escape')

    expect(fastLaunch.parseStageUnpackedDir(['exe', `--stage-unpacked-dir=${allowed}`])).toBe(allowed)
    expect(fastLaunch.parseStageUnpackedDir(['exe'])).toBeNull()
    expect(fastLaunch.isAllowedStageTarget(allowed, env)).toBe(true)
    expect(fastLaunch.isAllowedStageTarget(outside, env)).toBe(false)
    expect(fastLaunch.isAllowedStageTarget(traversal, env)).toBe(false)
  })

  it('stages a packaged app atomically with a .ready marker and skips if already staged', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seqeditor-stage-test-'))
    try {
      const sourceDir = path.join(root, 'source')
      const localAppData = path.join(root, 'local')
      const targetDir = path.join(localAppData, 'SeqEditor-Local', 'app', 'SeqEditor-2.17.31_1_2')

      // Not a packaged app yet -> rejected.
      fs.mkdirSync(sourceDir, { recursive: true })
      const rejected = await fastLaunch.stageUnpackedApp({
        sourceDir,
        targetDir,
        version: '2.17.31',
        env: { LOCALAPPDATA: localAppData },
      })
      expect(rejected).toEqual({ staged: false, reason: 'not-packaged-app' })

      // Populate minimal packaged Electron markers.
      fs.writeFileSync(path.join(sourceDir, 'SeqEditor.exe'), 'fake-exe', 'utf8')
      fs.mkdirSync(path.join(sourceDir, 'resources', 'app', 'electron'), { recursive: true })
      fs.writeFileSync(path.join(sourceDir, 'resources', 'app', 'electron', 'main.cjs'), '// main', 'utf8')

      const first = await fastLaunch.stageUnpackedApp({
        sourceDir,
        targetDir,
        version: '2.17.31',
        env: { LOCALAPPDATA: localAppData },
      })
      expect(first.staged).toBe(true)
      expect(fs.existsSync(path.join(targetDir, '.ready'))).toBe(true)
      expect(fs.existsSync(path.join(targetDir, 'SeqEditor.exe'))).toBe(true)
      expect(fs.existsSync(path.join(targetDir, 'resources', 'app', 'electron', 'main.cjs'))).toBe(true)

      const second = await fastLaunch.stageUnpackedApp({
        sourceDir,
        targetDir,
        version: '2.17.31',
        env: { LOCALAPPDATA: localAppData },
      })
      expect(second).toEqual({ staged: false, reason: 'already-ready' })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
