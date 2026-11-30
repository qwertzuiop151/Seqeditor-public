// Writing oligos into the user's own oligo table, as the app does it when "Add to oligo tables" is pressed (03.11.2026: the oligos are written in automatically when the
// button is pressed). The sheet is patched by io/oligoTableWrite.ts (pure); this drives the three steps that need the desktop app (electron/oligoTableWriter.cjs):
//   1. read the file (this also earns the write permission for its path, as every file the app has read does),
//   2. ask whether it can be replaced: 'closed'  -> patch the bytes, replace the file safely, READ IT BACK and check;
//                                       'locked'  -> Excel holds it: the SAME plan (planOligoWrite) is made from the workbook the running Excel has open, its cells are
//                                                    set there (not saved), and the workbook is READ BACK and checked like the file;
//   3. say what happened, in one sentence, from the result alone (`describeOligoWrite`).
// Every failure is an answer, not an exception, and the message says that the file did not get the oligos and why. THE FILE IS THE TRUTH: the app keeps no copy of its own for a list that has a file.
import type { Oligo } from './oligoMatch'
import type { StoredOligoTable } from './oligoTableStore'
import { gridFrom, oligosOfSheets, parseOligoTable, type GridSheet, type OligoTableParse } from './oligoTable'
import { nativeFolderAt, readFolderFile } from './quickOpen'
import { splitPath } from './splitPath'
import { describePatch, patchXlsxOligos, planOligoWrite, type CellGuard, type CellWrite, type OligoPatchReport } from './oligoTableWrite'

export type OpenWorkbookAnswer = { state: 'written'; saved?: boolean } | { state: 'changed'; message: string } | { state: 'no-excel' | 'not-open' | 'busy' } | { state: 'error'; message: string }

/** Every worksheet's used cells as the running Excel holds them (electron/oligoTableWriter.cjs Read-Sheets): where they start, and their text. */
export interface OpenSheet {
  name: string
  top: number
  left: number
  rows: unknown
}
export type OpenWorkbookList = { state: 'read'; sheets: unknown; saved?: boolean } | { state: 'no-excel' | 'not-open' | 'busy' } | { state: 'error'; message: string }

/** The sheets of an open workbook as the grids the rules work on (the same shape a file gives, oligoTable.ts GridSheet). Pure. */
export function gridsOfOpenWorkbook(sheets: unknown): GridSheet[] {
  return list<OpenSheet>(sheets).map((s) => ({ name: String(s.name ?? ''), rows: gridFrom(s.rows, Number(s.top) || 1, Number(s.left) || 1) }))
}

/** What Excel's refusal of a call means (electron/oligoTableWriter.cjs Test-Busy): a cell in edit mode or an open dialog, the usual case being a cell typed into without Enter. */
export const EXCEL_BUSY = 'Excel accepts no call while a cell is being edited or a dialog is open there: finish the entry in Excel, then press again.'

interface OligoTableBridge {
  oligoTableState(filePath: string): Promise<'closed' | 'locked' | 'missing'>
  oligoTableWriteFile(filePath: string, bytes: Uint8Array): Promise<{ backup: string }>
  oligoTableWriteOpen(filePath: string, sheet: string, writes: CellWrite[], guards: CellGuard[]): Promise<OpenWorkbookAnswer>
  oligoTableReadOpen?(filePath: string): Promise<OpenWorkbookList>
}

export type OligoTableWrite =
  /** The file itself was replaced (or needed nothing: `report` says so). */
  | { kind: 'file'; report: OligoPatchReport; backup: string | null }
  /** The cells were written into the workbook Excel has open; it is not saved. */
  | { kind: 'workbook'; report: OligoPatchReport }
  /** The file did not get the oligos; `why` is the reason, in words. */
  | { kind: 'none'; why: string }

const none = (why: string): OligoTableWrite => ({ kind: 'none', why })
const list = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : x == null ? [] : [x as T])
const bases = (s: string) => s.replace(/\s+/g, '').toUpperCase()

/**
 * What reading the written file back shows that it must not, or '' when the file holds exactly what it held before plus the written oligos. Checked with the READER on what is on
 * disk, not with the writer on what it meant to write: every written oligo is there under its name with its sequence, and EVERY oligo the file held before is still there, in
 * the same order, with the same name and sequence (12.11.2026: until then only the written names were looked for, so a write that had damaged another row of the list would have
 * passed its own check). Pure.
 */
export function readBackProblem(before: readonly Oligo[], after: readonly Oligo[], written: readonly Oligo[]): string {
  const rest = [...after]
  const missing: string[] = []
  for (const w of written) {
    const at = rest.findIndex((o) => o.name === w.name.trim() && bases(o.sequence) === bases(w.sequence))
    if (at < 0) missing.push(w.name.trim())
    else rest.splice(at, 1)
  }
  if (missing.length) return `reading it back did not show ${missing.join(', ')}`
  for (let i = 0; i < before.length; i++) {
    const o = rest[i]
    if (!o || o.name !== before[i].name || o.sequence !== before[i].sequence) return `reading it back showed ${before[i].name} changed or moved`
  }
  if (rest.length > before.length) return `reading it back showed more oligos than were written (${rest[before.length].name})`
  return ''
}

function bridgeOf(): OligoTableBridge | undefined {
  if (typeof window === 'undefined') return undefined
  const nb = (window as unknown as { seqEditorNative?: Partial<OligoTableBridge> }).seqEditorNative
  return nb && typeof nb.oligoTableState === 'function' && typeof nb.oligoTableWriteFile === 'function' && typeof nb.oligoTableWriteOpen === 'function' ? (nb as OligoTableBridge) : undefined
}

/**
 * The list as the RUNNING Excel holds it, when its file is open there; null when it is not (the file is closed, held by something else, or there is no desktop app), and then
 * the file is the list. Decided 12.11.2026, on whether a list that is open in Excel should be numbered after the open workbook: yes, if it is open, the open one,
 * which is the logical choice. What Excel shows includes what is not saved yet: oligos this app wrote into the workbook a minute ago, and rows typed by hand. Numbering after the
 * saved file offered those numbers a second time (the end-to-end gate had pinned that as a known limit). The rows come from the same sheet and columns the writer of the open
 * workbook uses (electron/oligoTableWriter.cjs Find-OligoSheet) and are read by the reader of a file (rowsToOligos), so "taken" means the same in both.
 */
// A STRING is the answer when the list IS open in Excel and could not be read from there (Excel busy, the call refused, PowerShell failing): the saved file is then NOT the list
// (it lacks what is unsaved), so the caller stops with this reason instead of numbering after the file (review 20.11.2026; until then every failure fell back to the file in
// silence; an older answer is never given, a project rule).
export async function readListFromOpenWorkbook(entry: StoredOligoTable): Promise<OligoTableParse | null | string> {
  const bridge = bridgeOf()
  const full = entry.path
  if (!bridge?.oligoTableReadOpen || !full || !/\.xlsx$/i.test(full)) return null
  try {
    if ((await bridge.oligoTableState(full)) !== 'locked') return null
  } catch {
    return null // whether it is open cannot be told; the file was read, and it is the list
  }
  try {
    const answer = await bridge.oligoTableReadOpen(full)
    if (answer.state === 'busy') return EXCEL_BUSY
    if (answer.state === 'error') return `the table is open in Excel and could not be read from there: ${answer.message}`
    if (answer.state !== 'read') return null // held, but not by the Excel running here (another program, another PC): the saved file is all there is
    return oligosOfSheets(gridsOfOpenWorkbook(answer.sheets)) // the reader of a file, on the open workbook's cells
  } catch (err) {
    return `the table is open in Excel and could not be read from there: ${(err as Error).message}`
  }
}

/**
 * The file is held: the oligos go into the workbook the running Excel has open, by the SAME plan a file gets (planOligoWrite on the workbook's cells, read a moment before), and
 * the workbook is read back and checked like a file (readBackProblem). Excel only sets the cells of the plan, after checking each still holds what the plan saw.
 */
async function writeIntoOpenWorkbook(bridge: OligoTableBridge, entry: StoredOligoTable, full: string, oligos: Oligo[]): Promise<OligoTableWrite> {
  const notHere = () => none(`${entry.name} cannot be written: it is write-protected or open in another program (not in the Excel running here).`)
  if (!bridge.oligoTableReadOpen) return notHere()
  const read = async (): Promise<GridSheet[] | OligoTableWrite> => {
    const a = await bridge.oligoTableReadOpen!(full)
    if (a.state === 'read') return gridsOfOpenWorkbook(a.sheets)
    if (a.state === 'busy') return none(EXCEL_BUSY)
    if (a.state === 'error') return none(`Excel refused the read: ${a.message}`)
    // 'locked' is what opening the file for writing was refused with: a program that holds it, or a file or share that is write-protected. Both are named, because only the
    // refusal was observed.
    return notHere()
  }
  const before = await read()
  if (!Array.isArray(before)) return before
  const plan = planOligoWrite(before, oligos)
  if (!plan.ok) return none(plan.error)
  const { ok: _ok, writes, guards, ...report } = plan
  if (!writes.length) return { kind: 'workbook', report }
  const answer = await bridge.oligoTableWriteOpen(full, report.sheet, writes, guards)
  if (answer.state === 'busy') return none(EXCEL_BUSY)
  if (answer.state === 'changed') return none(`The open workbook changed while the oligos were being placed (${answer.message}); nothing was written. Pressing again places them anew.`)
  if (answer.state === 'error') return none(`Excel refused the write: ${answer.message}`)
  if (answer.state !== 'written') return notHere()
  const after = await read()
  if (!Array.isArray(after)) return none(`The cells were set in the open workbook, but it could not be read back to check them. ${after.kind === 'none' ? after.why : ''}`.trim())
  const names = new Set([...report.filled, ...report.appended].map((w) => w.name))
  const written = oligos.filter((o, i) => names.has(o.name.trim()) && oligos.findIndex((x) => x.name.trim() === o.name.trim()) === i)
  const problem = readBackProblem(oligosOfSheets(before).oligos, oligosOfSheets(after).oligos, written)
  if (problem) return none(`The cells were set in the open workbook ${entry.name}, but ${problem}. It is not saved: closing it without saving discards them.`)
  return { kind: 'workbook', report }
}

export async function writeOligosIntoTable(entry: StoredOligoTable, oligos: Oligo[]): Promise<OligoTableWrite> {
  const bridge = bridgeOf()
  if (!bridge) return none('Writing into a file needs the desktop app.')
  const full = entry.path
  if (!full) return none(`${entry.name} has no stored file path; adding the file again once enables writing into it.`)
  if (!/\.xlsx$/i.test(full)) return none('Only .xlsx tables are written into.')
  const [dir, fileName] = splitPath(full) // a list at a drive root keeps the root as its folder (io/splitPath.ts)
  const folder = dir ? nativeFolderAt(dir) : null
  if (!folder) return none(`The folder of ${entry.name} is not reachable.`)
  try {
    const bytes = new Uint8Array(await (await readFolderFile(folder, fileName)).arrayBuffer())
    const state = await bridge.oligoTableState(full)
    if (state === 'missing') return none(`${entry.name} is not at ${full} any more.`)

    if (state === 'locked') return await writeIntoOpenWorkbook(bridge, entry, full, oligos)

    const patch = patchXlsxOligos(bytes, oligos, entry.parse.sheetName)
    if (!patch.ok) return none(patch.error)
    const { ok: _ok, bytes: patched, ...report } = patch
    if (!report.filled.length && !report.appended.length) return { kind: 'file', report, backup: null }
    const held = parseOligoTable(fileName, bytes.buffer as ArrayBuffer).oligos
    const { backup } = await bridge.oligoTableWriteFile(full, patched)
    const back = parseOligoTable(fileName, (await (await readFolderFile(folder, fileName)).arrayBuffer()) as ArrayBuffer)
    const names = new Set([...report.filled, ...report.appended].map((w) => w.name))
    const written = oligos.filter((o, i) => names.has(o.name.trim()) && oligos.findIndex((x) => x.name.trim() === o.name.trim()) === i)
    const problem = readBackProblem(held, back.oligos, written)
    if (problem) {
      // The file is put back as it was read: a list that does not read back as "what it held plus the new oligos" is not left in place for the user to find.
      try {
        await bridge.oligoTableWriteFile(full, bytes)
        return none(`The file was written, but ${problem}; it was put back as it was.`)
      } catch {
        return none(`The file was written, but ${problem}. The previous version is kept at ${backup}.`)
      }
    }
    return { kind: 'file', report, backup }
  } catch (err) {
    return none(`The file could not be written: ${(err as Error).message}`)
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** One sentence (and how loud it should be) for the toast, from the result alone. */
export function describeOligoWrite(res: OligoTableWrite, fileName: string): { level: 'success' | 'info' | 'warning'; text: string } {
  if (res.kind === 'none') return { level: 'warning', text: `Nothing was written. ${res.why}` }
  const r = res.report
  const wrote = r.filled.length + r.appended.length
  const notes: string[] = []
  if (r.already.length) notes.push(`${plural(r.already.length, 'oligo is', 'oligos are')} in the file already`)
  if (r.conflicts.length) notes.push(`${r.conflicts.map((c) => c.name).join(', ')} left as ${r.conflicts.length === 1 ? 'it is' : 'they are'}: the file has ${r.conflicts.length === 1 ? 'that name' : 'those names'} with another sequence`)
  const extra = notes.length ? `; ${notes.join('; ')}` : ''
  if (!wrote) {
    return r.conflicts.length
      ? { level: 'warning', text: `Nothing written into ${fileName}${extra}.` }
      : { level: 'info', text: `These oligos are in ${fileName} already.` }
  }
  const where = describePatch(r)
  if (res.kind === 'workbook') return { level: 'success', text: `${plural(wrote, 'oligo', 'oligos')} written into the open workbook ${fileName} (${where})${extra}. Not saved yet: save the workbook in Excel.` }
  return { level: 'success', text: `${plural(wrote, 'oligo', 'oligos')} written into ${fileName} (${where})${extra}.` }
}
