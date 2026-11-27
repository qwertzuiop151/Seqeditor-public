// WHAT THE APP THREW — a short diary of uncaught errors, kept for the next report.
//
// Same gap as the dialog watchdog next door, different symptom. On 2026-08-06 a user saw a
// JavaScript error in a running instance; by the time it could be looked at, the app had been
// reloaded and threw nothing, so the text was gone and the entry has sat in the memory file as
// "not measured" ever since. An error that is only ever seen once, on a machine 300 km away,
// cannot be diagnosed from a description of it.
//
// So the app remembers: the last few uncaught errors and rejected promises, with their stack head,
// in localStorage, and any feedback report carries them. It does NOT interrupt — an error box on
// top of an app that is still working would be worse than the error. It only makes sure that when
// something IS reported, the machine's own account goes with it.
import { readJSON, writeJSON } from '../util/localStore'

export interface LoggedError {
  at: string
  /** 'error' = an exception nobody caught · 'rejection' = a promise nobody handled ·
   *  'worker' = a worker thread died, which reaches this window as an event and not as a throw. */
  kind: 'error' | 'rejection' | 'worker' | 'process'
  message: string
  /** File:line:col where it came from, when the browser says. */
  where?: string
  /** The first few stack frames — enough to place it, short enough to read in an issue. */
  stack?: string
}

const KEY = 'seqeditor.errorLog.v1'
const MAX_ERRORS = 20
const KEEP_MS = 3 * 24 * 60 * 60 * 1000
const STACK_LINES = 6

let installed = false

// The age limit is applied on READ as well as on write. Applied on write alone, it only ran when a
// new error arrived, so a fault from five weeks earlier rode along on every report written since
// (issues #141-#148 all carried the 09.09. worker error).
function load(): LoggedError[] {
  const cutoff = Date.now() - KEEP_MS
  return readJSON<LoggedError[]>(KEY, []).filter((e) => e && typeof e.at === 'string' && Date.parse(e.at) >= cutoff)
}

/** Everything recorded, oldest first. */
export function loggedErrors(): LoggedError[] {
  return load()
}

export function clearLoggedErrors(): void {
  writeJSON(KEY, [])
}

/** PURE — the block that goes into an issue. Empty string when there is nothing to say. */
export function formatLoggedErrors(errors: LoggedError[]): string {
  if (!errors.length) return ''
  return errors
    .map((e) => [`${e.at}  ${e.kind}: ${e.message}`, e.where ? `    at ${e.where}` : '', e.stack ? e.stack.replace(/^/gm, '    ') : '']
      .filter(Boolean)
      .join('\n'))
    .join('\n\n')
}

/** PURE — how a repeated error should read: the same fault twice is one line, not two. */
export function summariseLoggedErrors(errors: LoggedError[]): string {
  if (!errors.length) return ''
  const counts = new Map<string, number>()
  for (const e of errors) counts.set(e.message, (counts.get(e.message) ?? 0) + 1)
  const parts = [...counts.entries()].map(([msg, n]) => (n > 1 ? `${msg} (${n}×)` : msg))
  return `${errors.length} uncaught error${errors.length === 1 ? '' : 's'} recorded: ${parts.join('; ')}`
}

function record(entry: Omit<LoggedError, 'at'>): void {
  const next = load()
  next.push({ at: new Date().toISOString(), ...entry })
  writeJSON(KEY, next.slice(-MAX_ERRORS))
}

function head(stack: unknown): string | undefined {
  return typeof stack === 'string' ? stack.split('\n').slice(0, STACK_LINES).join('\n') : undefined
}

/**
 * Start listening. Safe to call more than once, and deliberately never rethrows or preventDefaults:
 * this is a bystander, and an app must not behave differently because it is being watched.
 */
/**
 * Record a fault the app CAUGHT and worked around. Uncaught errors arrive on their own (below);
 * this is for the ones that never reach `window.onerror` because they happened on another thread —
 * a dead web worker is an EVENT here, not a throw, and issue #114 arrived as one sentence with no
 * message in it. Recovering from it silently would leave the next report just as empty.
 */
export function recordHandledError(message: string, detail: { where?: string; stack?: string } = {}): void {
  try {
    record({ kind: 'worker', message, where: detail.where, stack: head(detail.stack) })
  } catch {
    /* as below: a logger that throws would hide what it came to record */
  }
}

/**
 * Issue #213: what the main process found at start about the PREVIOUS run (a quit it never finished, a quit the exit guard had to
 * end) and about SeqEditor processes outside this run (electron/quitWitness.cjs). Recorded as kind 'process', so the next report
 * carries the institute machine's own account of why a closed SeqEditor still held its exe.
 */
export async function recordPreviousRunFindings(): Promise<void> {
  const nb = typeof window === 'undefined' ? undefined : (window as unknown as { seqEditorNative?: { previousRunFindings?: () => Promise<string[]> } }).seqEditorNative
  if (!nb?.previousRunFindings) return
  try {
    const found = await nb.previousRunFindings()
    for (const message of Array.isArray(found) ? found : []) record({ kind: 'process', message: String(message) })
  } catch {
    /* as below */
  }
}

export function installErrorLog(): void {
  if (installed || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  installed = true
  window.addEventListener('error', (e) => {
    try {
      const ev = e as ErrorEvent
      record({
        kind: 'error',
        message: String(ev.message || ev.error?.message || 'unknown error'),
        where: ev.filename ? `${ev.filename}:${ev.lineno}:${ev.colno}` : undefined,
        stack: head(ev.error?.stack),
      })
    } catch {
      /* a logger that throws inside an error handler would hide the error it came for */
    }
  })
  window.addEventListener('unhandledrejection', (e) => {
    try {
      const reason = (e as PromiseRejectionEvent).reason
      record({
        kind: 'rejection',
        message: String((reason as Error)?.message ?? reason ?? 'unknown rejection'),
        stack: head((reason as Error)?.stack),
      })
    } catch {
      /* as above */
    }
  })
}
