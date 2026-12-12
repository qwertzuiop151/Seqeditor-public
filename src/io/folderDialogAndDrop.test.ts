// Tests for Issue #218: fast native dialog flags, local first-pick defaultPath,
// drag-dropped folder recognition, and pending-dialog status pill wiring.
import Module, { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PENDING_DIALOG_AFTER,
  clearDialogSteps,
  getPendingDialog,
  subscribePendingDialog,
  waitingDialogMessage,
  watchDialog,
  type DialogPurpose,
} from './dialogWatch'
import { addFolderPathToSet, followFolderSet } from './useFolderSet'

const require_ = createRequire(import.meta.url)

type Handler = (event: unknown, ...args: unknown[]) => unknown

function loadMainWithDialogCapture() {
  const handlers: Record<string, Handler> = {}
  const listeners: Record<string, Handler> = {}
  const openCalls: Array<{ win: unknown; opts: Record<string, unknown> }> = []
  const saveCalls: Array<{ win: unknown; opts: Record<string, unknown> }> = []
  let nextPickFolder: { canceled: boolean; filePaths: string[] } = { canceled: true, filePaths: [] }
  const win = {
    webContents: { isLoading: () => true, send() {}, on() {}, setWindowOpenHandler() {}, openDevTools() {} },
    maximize() {}, on() {}, isMinimized: () => false, restore() {}, show() {}, focus() {},
    loadFile: () => Promise.resolve(), loadURL: () => Promise.resolve(),
  }
  const BrowserWindow = Object.assign(function () { return win }, { getAllWindows: () => [win] })
  const electron = {
    app: { on() {}, quit() {}, exit() {}, requestSingleInstanceLock: () => false, whenReady: () => new Promise(() => {}), getPath: () => join(tmpdir(), 'seqeditor-test-218'), setPath() {} },
    BrowserWindow,
    Menu: { setApplicationMenu() {} },
    shell: { openExternal() {} },
    dialog: {
      showOpenDialog: async (a: unknown, b?: Record<string, unknown>) => {
        if (b) openCalls.push({ win: a, opts: b })
        else openCalls.push({ win: undefined, opts: a as Record<string, unknown> })
        return nextPickFolder
      },
      showSaveDialog: async (a: unknown, b?: Record<string, unknown>) => {
        if (b) saveCalls.push({ win: a, opts: b })
        else saveCalls.push({ win: undefined, opts: a as Record<string, unknown> })
        return { canceled: true }
      },
      showMessageBoxSync: () => 1,
    },
    ipcMain: { handle: (ch: string, fn: Handler) => void (handlers[ch] = fn), on: (ch: string, fn: Handler) => void (listeners[ch] = fn) },
  }
  const M = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
  const original = M._load
  M._load = function (this: unknown, request: string, ...rest: unknown[]) {
    return request === 'electron' ? electron : original.call(this, request, ...rest)
  }
  const mainPath = resolve(__dirname, '../../electron/main.cjs')
  delete require_.cache[mainPath]
  try {
    require_(mainPath)
  } finally {
    M._load = original
  }
  return {
    handlers,
    listeners,
    openCalls,
    saveCalls,
    setNextPickFolder: (res: { canceled: boolean; filePaths: string[] }) => { nextPickFolder = res },
  }
}

describe('Electron native dialog options and folder drop (#218)', () => {
  let tmp: string
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'dialog-218-'))
  })
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true })
  })

  it('quickopen:pickFolder passes dontAddToRecent and local defaultPath on first pick, then lets OS remember', async () => {
    const { handlers, openCalls, setNextPickFolder } = loadMainWithDialogCapture()
    const picked = join(tmp, 'plasmids')
    mkdirSync(picked)
    setNextPickFolder({ canceled: false, filePaths: [picked] })

    const first = await handlers['quickopen:pickFolder']({})
    expect(first).toBe(picked)
    expect(openCalls).toHaveLength(1)
    expect(openCalls[0].opts.properties).toEqual(['openDirectory', 'dontAddToRecent'])
    expect(openCalls[0].opts.defaultPath).toBe(homedir())

    // Second pick omits defaultPath so Windows preserves the user's last folder
    setNextPickFolder({ canceled: true, filePaths: [] })
    expect(await handlers['quickopen:pickFolder']({})).toBeNull()
    expect(openCalls).toHaveLength(2)
    expect(openCalls[1].opts.properties).toEqual(['openDirectory', 'dontAddToRecent'])
    expect(openCalls[1].opts.defaultPath).toBeUndefined()
  })

  it('open:pickFiles and save:dialog symmetrically pass dontAddToRecent', async () => {
    const { handlers, openCalls, saveCalls } = loadMainWithDialogCapture()
    await handlers['open:pickFiles']({}, { title: 'Open', multi: true })
    await handlers['save:dialog']({}, 'pUC19.gb', ['gb'])

    expect(openCalls[0].opts.properties).toContain('dontAddToRecent')
    expect(saveCalls[0].opts.properties).toContain('dontAddToRecent')
  })

  it('drop:is-directory distinguishes real folders from files without granting write rights', () => {
    const { listeners } = loadMainWithDialogCapture()
    const sub = join(tmp, 'folder-a')
    const file = join(tmp, 'construct.gb')
    mkdirSync(sub)
    writeFileSync(file, 'LOCUS test')

    const eDir = { returnValue: null as unknown }
    listeners['drop:is-directory'](eDir, sub)
    expect(eDir.returnValue).toBe(true)

    const eFile = { returnValue: null as unknown }
    listeners['drop:is-directory'](eFile, file)
    expect(eFile.returnValue).toBe(false)

    const eMissing = { returnValue: null as unknown }
    listeners['drop:is-directory'](eMissing, join(tmp, 'does-not-exist'))
    expect(eMissing.returnValue).toBe(false)
  })
})

describe('dialogWatch pending-dialog status (#218)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    const g = globalThis as Record<string, unknown>
    g.window = new EventTarget()
    g.document = { hasFocus: () => true }
    clearDialogSteps()
  })
  afterEach(() => {
    clearDialogSteps()
    vi.useRealTimers()
    const g = globalThis as Record<string, unknown>
    delete g.window
    delete g.document
  })

  it('notifies subscribers after PENDING_DIALOG_AFTER ms and clears on focus-left or completion', () => {
    const seen: Array<DialogPurpose | null> = []
    const unsub = subscribePendingDialog((p) => seen.push(p))
    expect(seen).toEqual([null])

    const attempt = watchDialog('folder', 'native')
    vi.advanceTimersByTime(PENDING_DIALOG_AFTER - 1)
    expect(getPendingDialog()).toBeNull()

    vi.advanceTimersByTime(1)
    expect(getPendingDialog()).toBe('folder')
    expect(seen).toEqual([null, 'folder'])
    expect(waitingDialogMessage('folder')).toBe('Waiting for Windows folder dialog...')
    expect(waitingDialogMessage('save-as')).toBe('Waiting for Windows save dialog...')
    expect(waitingDialogMessage('open-construct')).toBe('Waiting for Windows file dialog...')

    // Focus leaving means the Windows dialog appeared -> clear indicator immediately
    window.dispatchEvent(new Event('blur'))
    expect(getPendingDialog()).toBeNull()
    expect(seen).toEqual([null, 'folder', null])

    attempt.picked(1, 'folder')
    unsub()
  })

  it('clears the pending status when the dialog finishes without firing blur', () => {
    const attempt = watchDialog('oligo-table', 'native')
    vi.advanceTimersByTime(PENDING_DIALOG_AFTER + 50)
    expect(getPendingDialog()).toBe('oligo-table')
    attempt.picked(1, 'file')
    expect(getPendingDialog()).toBeNull()
  })
})

describe('addFolderPathToSet for drag-dropped folders (#218)', () => {
  beforeEach(() => {
    const g = globalThis as Record<string, unknown>
    const storage = new Map<string, string>()
    g.localStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, v) },
      removeItem: (k: string) => { storage.delete(k) },
    }
    g.window = {
      seqEditorNative: {
        pickFolder: async () => null,
        listFolder: async () => ({ files: [] }),
        readFile: async () => ({}),
      },
    }
  })
  afterEach(() => {
    const g = globalThis as Record<string, unknown>
    delete g.window
    delete g.localStorage
  })

  it('adds a dropped folder once, notifies followers, and deduplicates repeats', async () => {
    const observed: string[][] = []
    const stop = followFolderSet((fs) => {
      observed.push(fs.map((f) => f.name))
    }, 'test-drop-set-218')

    // Let initial restore microtask settle
    await new Promise((r) => setTimeout(r, 0))

    const r1 = await addFolderPathToSet('C:/Users/lab/Plasmids', 'test-drop-set-218')
    expect(r1.added).toBe(true)
    expect(r1.folder.name).toBe('Plasmids')
    expect(observed[observed.length - 1]).toEqual(['Plasmids'])

    const r2 = await addFolderPathToSet('C:/Users/lab/Plasmids', 'test-drop-set-218')
    expect(r2.added).toBe(false)

    stop()
  })
})
