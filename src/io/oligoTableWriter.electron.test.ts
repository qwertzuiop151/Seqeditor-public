// electron/oligoTableWriter.cjs: looking at a file, replacing it safely, and the wiring of its three channels. Real files in a temp folder; no Excel here (the open-workbook
// script is run against a real Excel by dev/oligo-tables/oligo-table-write-open-workbook-gate.mjs), 03.11.2026.
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require_ = createRequire(import.meta.url)
const writer = require_('../../electron/oligoTableWriter.cjs') as {
  fileState(full: string): Promise<'closed' | 'locked' | 'missing'>
  writeFileSafely(full: string, bytes: Uint8Array, backupDir: string): Promise<{ backup: string }>
  pruneBackups(dir: string, base: string, keep?: number): Promise<void>
  scriptWith(main: string): string
  PS_CORE: string
  PS_ATTACH: string
  PS_READ: string
}
const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n') // the sources have Windows line ends

let dir: string
let backups: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oligo-writer-test-'))
  backups = join(dir, 'backups')
})
afterEach(() => {
  try {
    for (const f of readdirSync(dir)) {
      try {
        chmodSync(join(dir, f), 0o666)
      } catch {
        /* a folder */
      }
    }
  } catch {
    /* gone */
  }
  rmSync(dir, { recursive: true, force: true })
})

describe('fileState', () => {
  it('closed for a file that can be written, missing for one that is not there', async () => {
    const f = join(dir, 'a.xlsx')
    writeFileSync(f, 'old')
    expect(await writer.fileState(f)).toBe('closed')
    expect(readFileSync(f, 'utf8')).toBe('old') // looking does not write
    expect(await writer.fileState(join(dir, 'gone.xlsx'))).toBe('missing')
  })
})

describe('writeFileSafely', () => {
  it('replaces the content, keeps a copy of the old one in the backup folder (not beside the file) and leaves no temp file', async () => {
    const f = join(dir, 'list.xlsx')
    writeFileSync(f, 'OLD CONTENT')
    const { backup } = await writer.writeFileSafely(f, new Uint8Array(Buffer.from('NEW CONTENT')), backups)
    expect(readFileSync(f, 'utf8')).toBe('NEW CONTENT')
    expect(readFileSync(backup, 'utf8')).toBe('OLD CONTENT')
    expect(backup.startsWith(backups)).toBe(true)
    expect(readdirSync(dir).sort()).toEqual(['backups', 'list.xlsx']) // nothing else next to the file
  })

  it('does not make a file that is not there', async () => {
    await expect(writer.writeFileSafely(join(dir, 'nope.xlsx'), new Uint8Array([1]), backups)).rejects.toThrow()
    expect(readdirSync(dir)).toEqual([])
  })

  it('a file that cannot be replaced stays as it was, and the temp file is removed', async () => {
    const f = join(dir, 'locked.xlsx')
    writeFileSync(f, 'ORIGINAL')
    chmodSync(f, 0o444) // read-only: the rename over it is refused, as it is for a file Excel holds
    await expect(writer.writeFileSafely(f, new Uint8Array(Buffer.from('NEW')), backups)).rejects.toThrow()
    expect(readFileSync(f, 'utf8')).toBe('ORIGINAL')
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('keeps the newest ten backups of a file and no more', async () => {
    const f = join(dir, 'list.xlsx')
    writeFileSync(f, 'v0')
    for (let i = 1; i <= 13; i++) {
      await writer.writeFileSafely(f, new Uint8Array(Buffer.from(`v${i}`)), backups)
      await new Promise((r) => setTimeout(r, 2)) // the backup names carry the time
    }
    const kept = readdirSync(backups)
    expect(kept.length).toBe(10)
    expect(readFileSync(join(backups, kept[kept.length - 1]), 'utf8')).toBe('v12') // the newest holds what the last write replaced
  })
})

describe('the script that reaches Excel', () => {
  it('attaches to the RUNNING Excel only and never saves, closes or opens a file', () => {
    expect(writer.PS_ATTACH).toContain("GetActiveObject('Excel.Application')")
    for (const s of [writer.PS_CORE, writer.PS_ATTACH]) {
      expect(s).not.toMatch(/New-Object\s+-ComObject/i)
      expect(s).not.toMatch(/Workbooks\.Open|\.Save\(|\.SaveAs|\.Close\(|\.Quit\(/i)
    }
    expect(writer.PS_CORE).not.toContain('GetActiveObject') // the core can be driven by a test that starts its own hidden Excel
  })

  it('reading the open workbook attaches the same way, writes no cell and never saves', () => {
    expect(writer.PS_READ).toContain("GetActiveObject('Excel.Application')")
    expect(writer.PS_READ).toContain('Read-Sheets $found.wb $a')
    expect(writer.PS_READ).not.toMatch(/New-Object -ComObject|Workbooks\.Open|\.Save\b|\.SaveAs\b|Value2\s*=/)
    const readFn = writer.PS_CORE.slice(writer.PS_CORE.indexOf('function Read-Sheets'), writer.PS_CORE.indexOf('function Set-Cells'))
    expect(readFn).not.toMatch(/Value2\s*=|\.Save\b/)
    expect(writer.PS_ATTACH).toContain('Set-Cells $found.wb $a')
  })

  // Review 20.11.2026: the rules (which sheet, which columns, which row) are written ONCE, in src/io/oligoTable.ts and oligoTableWrite.ts; the script had its own copy of them
  it('decides nothing: no header pattern, no column search, no row choice in the script', () => {
    const all = writer.PS_CORE + writer.PS_ATTACH + writer.PS_READ
    expect(all).not.toMatch(/oligo\\s\*name|primer\\s\*name|'sequence'/i)
    expect(all).not.toMatch(/function (Find-Columns|Find-OligoSheet|Read-Oligos|Write-Oligos)\b/)
    // and it checks every cell of the plan before it sets any: a cell typed into meanwhile is not written over
    const set = writer.PS_CORE.slice(writer.PS_CORE.indexOf('function Set-Cells'))
    expect(set.indexOf("state = 'changed'")).toBeLessThan(set.indexOf('.Value2 = $text'))
  })

  // 20.11.2026, found by the open-workbook gate part B: PowerShell wraps the COM error of GetActiveObject, and reading only the outer exception turned "no Excel
  // running" into 'error' (a list held by another program then stopped Number oligos with a wrong reason). Both codes are read along the whole chain.
  it('reads the COM error codes on the INNER exceptions too (no Excel running is no-excel, a refused call is busy)', () => {
    const attach = writer.PS_ATTACH.slice(writer.PS_ATTACH.indexOf('function Get-RunningExcel'))
    expect(attach).toMatch(/\$e = \$e\.InnerException/)
    expect(attach).toMatch(/-contains -2147221021/)
    const busy = writer.PS_CORE.slice(writer.PS_CORE.indexOf('function Test-Busy'), writer.PS_CORE.indexOf('function Find-OpenWorkbookPatiently'))
    expect(busy).toMatch(/\$e = \$e\.InnerException/)
  })

  it('is handed to PowerShell as an encoded command (UTF-16, base64) with the core in front of the attach part', () => {
    const decoded = Buffer.from(writer.scriptWith(writer.PS_ATTACH), 'base64').toString('utf16le')
    expect(decoded.indexOf('function Set-Cells')).toBeGreaterThan(-1)
    expect(decoded.indexOf('function Set-Cells')).toBeLessThan(decoded.indexOf("GetActiveObject('Excel.Application')"))
  })
})

describe('the wiring (source guard: main.cjs cannot be loaded here)', () => {
  const main = read('../../electron/main.cjs')
  const preload = read('../../electron/preload.cjs')

  it('all three channels go through the same allowlist and the .xlsx check, and the backups go to the app data folder', () => {
    expect(main).toMatch(/function oligoTablePath\(p\) \{[\s\S]*writablePaths\.has\(full\)[\s\S]*\.xlsx/)
    for (const ch of ['oligotable:state', 'oligotable:writeFile', 'oligotable:writeOpen', 'oligotable:readOpen']) expect(main).toContain(`ipcMain.handle('${ch}'`)
    expect(main).toMatch(/'oligotable:readOpen', \(_e, p\) => oligoTableWriter\.readOpenWorkbook\(oligoTablePath\(p\)/) // reading the open workbook is behind the allowlist too
    expect(main).toMatch(/app\.on\('will-quit', \(\) => oligoTableWriter\.endRunningPowerShell\(\)\)/) // no PowerShell outlives the app (it would keep Excel alive)
    expect(main).toMatch(/oligoTablePath\(p\), bytes|oligoTablePath\(p\),\s*bytes/)
    expect(main).toContain("path.join(app.getPath('userData'), 'oligo-table-backups')")
  })

  it('the preload offers the three, and the packaged app copies the module (it copies every electron/*.cjs)', () => {
    for (const fn of ['oligoTableState', 'oligoTableWriteFile', 'oligoTableWriteOpen', 'oligoTableReadOpen']) expect(preload).toContain(`${fn}:`)
    expect(existsSync(join(__dirname, '../../electron/oligoTableWriter.cjs'))).toBe(true)
    expect(read('../../scripts/package-electron-manual.sh')).toContain('cp electron/*.cjs "$APP/electron/"')
  })

  it('the button writes: it reads the file of the list first, writes into it, reads it again, and no copy of the app takes the oligos instead; it cannot be pressed twice while it works', () => {
    const plan = read('../tools/cloning/PlanResult.tsx')
    // the order of the chain is in oligoListActions.ts since 12.11.2026 (and run by oligoListActions.test.ts); the view keeps the "cannot be pressed twice"
    const actions = read('../tools/cloning/oligoListActions.ts')
    expect(actions).toMatch(/await freshEntry\(args\.chosen, args\.refreshFiles, args\.readOpen\)[\s\S]*const res = await \(args\.write \?\? writeOligosIntoTable\)\(entry, oligos\)\n\s+if \(res\.kind === 'file'\) await args\.refreshFiles\(\)/)
    expect(actions).not.toMatch(/addOligos|appOnly/) // no copy of the app's own takes the oligos instead of the file (review 20.11.2026)
    // REVISED in the UI prototype P5: the two buttons are disabled by the step of the chain (a list is chosen and there is something to write: cloning/oligoStep.ts oligoListButtonsCanAct) AND while the action works
    expect(plan).toMatch(/onClick=\{addToTables\} disabled=\{!listButtonsAct \|\| working\}/)
    expect(plan).toMatch(/onClick=\{numberOligos\} disabled=\{!listButtonsAct \|\| working\}/)
  })
})
