// Why a closed SeqEditor can still hold its exe (issue #213), and the guarantee that it does not.
//
// The portable exe is a launcher: it unpacks the app into %TEMP%, starts it and WAITS for that one
// process (electron-builder 26.15.3 portable.nsi: `ExecWait`, then `RMDir /r` of the unpacked folder).
// While the launcher waits, Windows refuses to delete or replace the exe ("File In Use"). So an exe
// that stays locked after the window is closed means the app process did not end, or the launcher
// did not. On the institute machine this happened more than once, and nothing there could say which.
//
// Three parts, all in the main process:
// 1. A quit trace in the profile: when this run started and every step of its quit (all windows
//    closed, before-quit, will-quit, quit, process exit). The NEXT run reads it.
// 2. An exit guard: at will-quit a hidden PowerShell holds a handle to THIS process (checked by its
//    path, so a reused process id is never touched) and ends it if it is still alive GUARD_MS later.
//    It notes that it had to, in the profile, before it does.
// 3. At start, findings for the error log (and so for the next issue): a previous run that never
//    finished its quit, a previous run the guard had to end, and every SeqEditor process on the
//    machine outside this run's own tree, with path, parent and start time.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, execFile } = require('node:child_process')

/** How long a quitting app may take before the guard ends it. A normal quit measured 24.11.2026 (see the gate in dev/harness/quit-witness-*.mjs). */
const GUARD_MS = 10000

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))
  } catch {
    return null
  }
}

function writeJson(file, value) {
  try {
    fs.writeFileSync(file, JSON.stringify(value, null, 1))
  } catch {
    // a witness that throws would break the quit it is watching
  }
}

/** PURE. What the previous run's trace and guard note say, as sentences for the error log. `alive` = that process is still running. */
function previousRunFindings(trace, guard, alive) {
  const out = []
  if (guard && guard.endedAt) {
    out.push(`exit: the previous SeqEditor (pid ${guard.pid ?? '?'}) had not ended ${Math.round((guard.waitedMs ?? GUARD_MS) / 1000)} s after it was asked to quit; the exit guard ended it at ${guard.endedAt}. Last step it reached: ${guard.lastStep ?? 'unknown'}.`)
  }
  if (trace && Array.isArray(trace.steps) && !trace.steps.some((s) => s[0] === 'process exit')) {
    const last = trace.steps[trace.steps.length - 1]
    const reached = last ? `${last[0]} at ${last[1]}` : 'none (it was never asked to quit)'
    if (alive) out.push(`exit: the previous SeqEditor (pid ${trace.pid}, started ${trace.startedAt}) is STILL RUNNING. Last quit step: ${reached}.`)
    else if (!(guard && guard.pid === trace.pid)) out.push(`exit: the previous SeqEditor (pid ${trace.pid}, started ${trace.startedAt}) ended without finishing its quit. Last quit step: ${reached}.`)
  }
  return out
}

/** PURE. Processes (from Win32_Process) that are SeqEditor but not part of this run: not itself, not its children, not its launcher. */
function foreignProcesses(list, ownPid, ownParentPid) {
  const own = new Set([ownPid, ownParentPid])
  return list.filter((p) => !own.has(p.ProcessId) && p.ParentProcessId !== ownPid)
}

function describe(p) {
  return `${p.Name} pid ${p.ProcessId}, parent ${p.ParentProcessId}, started ${p.CreationDate || '?'}, ${p.ExecutablePath || 'path unknown'}`
}

/** Every process whose image name starts with SeqEditor, as Win32_Process reports it. Resolves to [] on any failure. */
function seqEditorProcesses() {
  if (process.platform !== 'win32') return Promise.resolve([])
  const script =
    "$ErrorActionPreference='SilentlyContinue'; " +
    "@(Get-CimInstance Win32_Process -Filter \"Name like 'SeqEditor%'\" | ForEach-Object { [pscustomobject]@{ Name=$_.Name; ProcessId=[int]$_.ProcessId; ParentProcessId=[int]$_.ParentProcessId; ExecutablePath=$_.ExecutablePath; CreationDate=$(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') }) } }) | ConvertTo-Json -Compress"
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 20000, cwd: os.tmpdir() },
      (err, stdout) => {
        if (err) return resolve([])
        try {
          const v = JSON.parse(String(stdout).trim() || '[]')
          resolve(Array.isArray(v) ? v : [v])
        } catch {
          resolve([])
        }
      },
    )
  })
}

/** Start the hidden guard for THIS process. Its working folder is %TEMP% itself, never the app's unpack folder (a child sitting in that folder keeps the launcher from removing it). */
function startExitGuard(guardFile, lastStep, target = { pid: process.pid, exe: process.execPath }, waitMs = GUARD_MS) {
  if (process.platform !== 'win32') return
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    `$p = Get-Process -Id ${target.pid}`,
    'if (-not $p) { exit }',
    'if ($p.Path -ne $env:SEQ_GUARD_EXE) { exit }',
    `if ($p.WaitForExit(${waitMs})) { exit }`,
    `$note = @{ pid = ${target.pid}; waitedMs = ${waitMs}; lastStep = $env:SEQ_GUARD_STEP; endedAt = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress`,
    '[System.IO.File]::WriteAllText($env:SEQ_GUARD_FILE, $note)',
    '$p.Kill()',
  ].join('; ')
  try {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      // NOT detached: a detached PowerShell has no console and runs nothing at all (measured 24.11.2026: exit 0, script never ran).
      // A plain child is not ended with this process, so it outlives a hang it is there to end.
      stdio: 'ignore',
      windowsHide: true,
      cwd: os.tmpdir(),
      env: { ...process.env, SEQ_GUARD_EXE: target.exe, SEQ_GUARD_FILE: guardFile, SEQ_GUARD_STEP: lastStep },
    })
    child.unref()
  } catch {
    // no guard is no worse than before
  }
}

/** Install on `app` before it is ready. Returns `takeFindings()`: the sentences for the error log, once (a reloaded window does not record them twice). */
function installQuitWitness(app) {
  const userData = app.getPath('userData')
  const traceFile = path.join(userData, 'quit-trace.json')
  const guardFile = path.join(userData, 'quit-guard.json')
  const previous = readJson(traceFile)
  const guard = readJson(guardFile)
  try {
    fs.rmSync(guardFile, { force: true })
  } catch {}

  const trace = { pid: process.pid, exe: process.execPath, launcher: process.env.PORTABLE_EXECUTABLE_FILE || null, startedAt: new Date().toISOString(), steps: [] }
  fs.mkdirSync(userData, { recursive: true })
  writeJson(traceFile, trace)
  const step = (name) => {
    trace.steps.push([name, new Date().toISOString()])
    writeJson(traceFile, trace)
  }
  let guarded = false
  app.on('window-all-closed', () => step('all windows closed'))
  app.on('before-quit', () => step('before-quit'))
  app.on('will-quit', () => {
    step('will-quit')
    if (!guarded) {
      guarded = true
      startExitGuard(guardFile, 'will-quit')
    }
  })
  app.on('quit', () => step('quit'))
  process.on('exit', () => step('process exit'))

  const findings = seqEditorProcesses().then((list) => {
    const alive = !!previous && list.some((p) => p.ProcessId === previous.pid && p.ExecutablePath === previous.exe)
    const out = previousRunFindings(previous, guard, alive)
    for (const p of foreignProcesses(list, process.pid, process.ppid)) {
      if (alive && p.ProcessId === previous.pid) continue
      out.push(`exit: another SeqEditor process is running: ${describe(p)}.`)
    }
    return out
  })
  let taken = false
  return {
    takeFindings: async () => {
      if (taken) return []
      taken = true
      return findings
    },
  }
}

module.exports = { installQuitWitness, previousRunFindings, foreignProcesses, startExitGuard, GUARD_MS }
