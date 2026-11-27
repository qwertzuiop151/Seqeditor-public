'use strict'
// Writing oligos into the user's own oligo table (.xlsx). Main process only: the renderer decides WHAT goes where (src/io/oligoTableWrite.ts patches the sheet XML), this module
// does what only the main process can: look at the file, replace it safely, and reach a workbook that Excel has open.
//
//   closed file  -> fileState() says so, the renderer patches the bytes, writeFileSafely() replaces the file (a copy of the old one first, then a temp file, then a rename)
//   open in Excel -> Windows keeps the file locked, so it cannot be replaced; writeIntoOpenWorkbook() writes the cells into the workbook in the RUNNING Excel instead (the user saves)
//
// 03.11.2026: pressing "Add to oligo tables" has to put the oligos into the Excel file, automatically, and the
// file was open in Excel at the time.
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { writeFileAtomic, isLockError } = require('./atomicFileWrite.cjs')

/** 'closed' (can be replaced), 'locked' (another program, in practice Excel, holds it) or 'missing'. Opens it for writing and closes it again; nothing is written. */
async function fileState(full) {
  let fh
  try {
    fh = await fs.promises.open(full, 'r+')
    return 'closed'
  } catch (err) {
    if (err && err.code === 'ENOENT') return 'missing'
    if (isLockError(err)) return 'locked'
    throw err
  } finally {
    if (fh) await fh.close()
  }
}

const KEEP_BACKUPS = 10

/** The newest backups of one file stay, the rest go. Names: `<file>.<iso time>.bak`. */
async function pruneBackups(backupDir, base, keep = KEEP_BACKUPS) {
  const names = (await fs.promises.readdir(backupDir)).filter((n) => n.startsWith(`${base}.`) && n.endsWith('.bak')).sort()
  for (const n of names.slice(0, Math.max(0, names.length - keep))) await fs.promises.rm(path.join(backupDir, n), { force: true })
}

/**
 * Replace `full` by `bytes` without ever leaving it half written (global rule: an existing file is never opened for truncation). A copy of what is there goes to `backupDir`
 * first (not into the user's folder), then the write goes through a temp file and a rename (atomicFileWrite.cjs). Any failure leaves the original as it was; a file that is
 * locked fails at the rename.
 */
async function writeFileSafely(full, bytes, backupDir) {
  await fs.promises.access(full) // it has to be there: this replaces a file, it does not make one
  const base = path.basename(full)
  await fs.promises.mkdir(backupDir, { recursive: true })
  const backup = path.join(backupDir, `${base}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`)
  await fs.promises.copyFile(full, backup)
  await writeFileAtomic(full, Buffer.from(bytes))
  await pruneBackups(backupDir, base).catch(() => {})
  return { backup }
}

// ---- the open workbook -------------------------------------------------------
// PowerShell, because Excel's automation interface (COM) is reachable from there without any native module. The arguments travel as base64 JSON in an environment variable
// (no quoting of sequences and names in a command line), the answer is ONE line of JSON on stdout. It attaches to the RUNNING Excel only (GetActiveObject): it never starts
// one, and it never opens a file. It writes cells and does NOT save: what the user has unsaved in that workbook is theirs, and the user saves.
//
// It decides nothing: the rules (which sheet, which columns, which row) are src/io/oligoTable.ts and oligoTableWrite.ts, for the file and for the open workbook alike.
const PS_CORE = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 6)) }
function Norm([string]$s) { return ([regex]::Replace($s, '\s+', '')).ToUpperInvariant() }
function Letter([int]$n) { $s = ''; while ($n -gt 0) { $r = ($n - 1) % 26; $s = [char](65 + $r) + $s; $n = [math]::Floor(($n - 1) / 26) }; return $s }

# Excel names a workbook by the path it was OPENED with: a list on a network drive opened as \\server\share\x.xlsx is not "Z:\x.xlsx" to Excel, nor is a short (8.3) or a subst
# path. So a workbook of the same file NAME that is not named by the same path is taken when it is the only one of that name and it is the same file on disk (same size and
# time of the last write; two copies of a list in two folders differ in that). Review 20.11.2026.
function Find-OpenWorkbook($xl, [string]$path) {
  $same = @()
  $leaf = [IO.Path]::GetFileName($path)
  foreach ($w in $xl.Workbooks) {
    if ([string]::Equals($w.FullName, $path, [StringComparison]::OrdinalIgnoreCase)) { return $w }
    if ([string]::Equals($w.Name, $leaf, [StringComparison]::OrdinalIgnoreCase)) { $same += $w }
  }
  if ($same.Count -ne 1) { return $null }
  try {
    $there = Get-Item -LiteralPath ([string]$same[0].FullName)
    $here = Get-Item -LiteralPath $path
    if ($there.Length -eq $here.Length -and $there.LastWriteTimeUtc -eq $here.LastWriteTimeUtc) { return $same[0] }
  } catch { }
  return $null
}

# Excel refuses a call from outside while a cell is being edited or a dialog is open (RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER, VBA_E_IGNORE). The user typed in Excel and
# switched to SeqEditor without pressing Enter: the call is tried again for a moment, then the answer is 'busy', and nothing has been written (the first call is the one refused).
function Test-Busy($err) {
  # every exception of the chain: PowerShell wraps the COM error, possibly more than once
  $e = $err.Exception
  while ($e) {
    $h = 0; try { $h = $e.HResult } catch { }
    if ($h -eq -2147418111 -or $h -eq -2147417846 -or $h -eq -2146777998) { return $true }
    $e = $e.InnerException
  }
  return $false
}
function Find-OpenWorkbookPatiently($xl, [string]$path) {
  for ($i = 0; $i -lt 20; $i++) {
    try { return @{ wb = (Find-OpenWorkbook $xl $path) } } catch { if (-not (Test-Busy $_)) { throw } }
    Start-Sleep -Milliseconds 150
  }
  return @{ busy = $true }
}



# A cell that has no format of its own (the workbook's normal font, no fill) looks like the cell above it: the lab list is Arial 10 down its columns, a new cell would be Calibri 11
# (03.11.2026: "arial 10pt"). A cell that has a format of its own keeps it. A format that cannot be copied is not a reason to fail the write.
function Copy-Format($from, $to) {
  if ($null -eq $from) { return }
  try {
    $normal = $to.Worksheet.Parent.Styles.Item('Normal')
    if ($to.Font.Name -ne $normal.Font.Name -or $to.Font.Size -ne $normal.Font.Size -or $to.Interior.ColorIndex -ne -4142) { return }
    $to.Font.Name = $from.Font.Name; $to.Font.Size = $from.Font.Size
    $to.Font.Bold = $from.Font.Bold; $to.Font.Italic = $from.Font.Italic; $to.Font.Color = $from.Font.Color
    $to.HorizontalAlignment = $from.HorizontalAlignment; $to.VerticalAlignment = $from.VerticalAlignment; $to.WrapText = $from.WrapText
    $to.NumberFormat = $from.NumberFormat
    if ($from.Interior.ColorIndex -ne -4142) { $to.Interior.Color = $from.Interior.Color }
  } catch { }
}

# THIS SCRIPT DECIDES NOTHING (review 20.11.2026). Which sheet, which columns, which row an oligo goes on: all of it is src/io/oligoTable.ts and oligoTableWrite.ts, the same code
# that reads and writes the file. Until then this script had its own copy of those rules, and two copies of one rule are two rules. It does two things only:
#   Read-Sheets  every worksheet's used cells, as text, with the row and column they start at (the renderer turns them into the grid it makes of a file);
#   Set-Cells    the cells the renderer's plan names, after checking that every one of them still holds what it held when the plan was made: a cell typed into meanwhile is not
#                written over, and then NOTHING is written ('changed').
function Read-Sheets($wb) {
  $sheets = New-Object System.Collections.ArrayList
  foreach ($ws in $wb.Worksheets) {
    $u = $ws.UsedRange
    $nr = $u.Rows.Count; $nc = $u.Columns.Count
    $rows = New-Object System.Collections.ArrayList
    if ($nr -eq 1 -and $nc -eq 1) {
      [void]$rows.Add(@(, ([string]$u.Value2)))
    } else {
      $v = $u.Value2
      for ($i = 1; $i -le $nr; $i++) {
        $row = New-Object string[] $nc
        for ($j = 1; $j -le $nc; $j++) { $row[$j - 1] = [string]$v[$i, $j] }
        [void]$rows.Add($row)
      }
    }
    [void]$sheets.Add(@{ name = [string]$ws.Name; top = [int]$u.Row; left = [int]$u.Column; rows = $rows })
  }
  return @{ state = 'read'; sheets = $sheets; saved = [bool]$wb.Saved }
}

function Set-Cells($wb, $a) {
  $ws = $null
  try { $ws = $wb.Worksheets.Item([string]$a.sheet) } catch { return @{ state = 'changed'; message = "The sheet $($a.sheet) is not in the open workbook any more." } }
  foreach ($w in @($a.writes)) {
    $now = ([string]$ws.Cells.Item([int]$w.row, [int]$w.col + 1).Value2).Trim()
    if ($now -ne ([string]$w.expect).Trim()) { return @{ state = 'changed'; message = "Cell $(Letter ([int]$w.col + 1))$($w.row) holds ""$now"" now." } }
  }
  foreach ($g in @($a.guards)) {
    $now = ([string]$ws.Cells.Item([int]$g.row, [int]$g.col + 1).Value2).Trim()
    if ($now -ne ([string]$g.text).Trim()) { return @{ state = 'changed'; message = "Cell $(Letter ([int]$g.col + 1))$($g.row) holds ""$now"" now, not $($g.text)." } }
  }
  foreach ($w in @($a.writes)) {
    $c = $ws.Cells.Item([int]$w.row, [int]$w.col + 1)
    $text = [string]$w.text
    $c.Value2 = $text
    # Excel turns typed text into a number or a date where it can ("3-5" is a date): what it shows must be the text, else it goes in as text (the apostrophe Excel itself uses)
    if ([string]$c.Value2 -ne $text) { $c.Value2 = "'" + $text }
    if ($null -ne $w.like) { Copy-Format $ws.Cells.Item([int]$w.like, [int]$w.col + 1) $c }
  }
  return @{ state = 'written'; saved = $false }
}
`

// The part that attaches to the running Excel. A different first part (a test starting its own hidden Excel on a copy) can be put in front of PS_CORE's functions instead.
const attach = (call) => String.raw`
# Attach to the running Excel. MK_E_UNAVAILABLE (no Excel registered as running) is 'no-excel'; any other refusal (a policy that blocks the call, an Excel running as another
# user) is an error with its message, not "there is no Excel".
function Get-RunningExcel {
  try { return [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') } catch {
    # PowerShell wraps the COM error of a .NET call in a MethodInvocationException: the code is on the INNER exception (found 20.11.2026 by the open-workbook
    # gate, part B: with no Excel running the answer was 'error' and a list held by another program stopped Number oligos with a wrong reason)
    $e = $_.Exception; $codes = @()
    while ($e) { try { $codes += $e.HResult } catch { }; $e = $e.InnerException }
    if ($codes -contains -2147221021) { return $null }
    throw
  }
}
$a = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:SEQ_OLIGO_ARGS)) | ConvertFrom-Json
try {
  $xl = Get-RunningExcel
  if (-not $xl) { Out-Json @{ state = 'no-excel' }; exit 0 }
  $found = Find-OpenWorkbookPatiently $xl $a.path
  if ($found.busy) { Out-Json @{ state = 'busy' }; exit 0 }
  if (-not $found.wb) { Out-Json @{ state = 'not-open' }; exit 0 }
  Out-Json (& ${call} $found.wb $a)
} catch {
  if (Test-Busy $_) { Out-Json @{ state = 'busy' } } else { Out-Json @{ state = 'error'; message = $_.Exception.Message } }
}
`
const PS_ATTACH = attach('Set-Cells')

// The same attachment, for READING the list out of the open workbook. Nothing is written and nothing is saved.
const PS_READ = attach('Read-Sheets')

/** The whole script as PowerShell reads it (-EncodedCommand wants UTF-16LE base64). */
function scriptWith(main) {
  return Buffer.from(PS_CORE + main, 'utf16le').toString('base64')
}

// The PowerShell processes that are talking to Excel right now. One that is still waiting when the app quits is ended with it: left behind, it would hold its references
// into Excel, and an Excel with references from outside does not end when the user closes it but stays in the background, without a window (review 20.11.2026: on the
// institute PC an .xlsx could not be deleted after SeqEditor was closed, "the file is in use", nothing open).
const running = new Set()
/** End every PowerShell this module started that has not ended yet. Called when the app quits. */
function endRunningPowerShell() {
  for (const child of running) {
    try {
      child.kill()
    } catch {
      // gone already
    }
  }
  running.clear()
}

/** Run a PowerShell script, parse its one line of JSON. `hardLimitMs` is only the upper bound for an Excel that never answers; an error or an exit ends it at once. */
function runPowerShell(encoded, args, hardLimitMs = 25000) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
      windowsHide: true,
      env: { ...process.env, SEQ_OLIGO_ARGS: Buffer.from(JSON.stringify(args), 'utf8').toString('base64') },
    })
    running.add(child)
    // the bytes, decoded once at the end: a character of more than one byte (a name with "ä" or "µ") may be split between two chunks, and decoding chunk by chunk breaks it
    const out = []
    const err = []
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Excel did not answer. Close any dialog open in Excel and try again.'))
    }, hardLimitMs)
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    child.on('error', (e) => {
      clearTimeout(timer)
      running.delete(child)
      reject(e)
    })
    child.on('close', () => {
      clearTimeout(timer)
      running.delete(child)
      const line = Buffer.concat(out).toString('utf8').trim().split(/\r?\n/).filter(Boolean).pop()
      if (!line) return reject(new Error(Buffer.concat(err).toString("utf8").trim().slice(0, 300) || 'No answer from PowerShell.'))
      try {
        resolve(JSON.parse(line))
      } catch {
        reject(new Error(`Unreadable answer: ${line.slice(0, 200)}`))
      }
    })
  })
}

/**
 * Set the cells of the renderer's plan (src/io/oligoTableWrite.ts planOligoWrite) in `full` as the running Excel has it open, on `sheet`; nothing is saved. Resolves to: state
 * written | changed (a cell of the plan holds something else now; nothing was written) | busy | no-excel | not-open | error.
 */
function writeIntoOpenWorkbook(full, sheet, writes, guards) {
  return runPowerShell(scriptWith(PS_ATTACH), { path: full, sheet: String(sheet || ''), writes: writes || [], guards: guards || [] })
}

/** Every worksheet of `full` as the running Excel has it open, saved or not (its used cells as text). Resolves to: state read (sheets, saved) | busy | no-excel | not-open | error. */
function readOpenWorkbook(full) {
  return runPowerShell(scriptWith(PS_READ), { path: full })
}

module.exports = { fileState, writeFileSafely, pruneBackups, writeIntoOpenWorkbook, readOpenWorkbook, runPowerShell, endRunningPowerShell, scriptWith, PS_CORE, PS_ATTACH, PS_READ, isLockError }
