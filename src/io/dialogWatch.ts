// WHAT HAPPENED WHEN THE BUTTON WAS PRESSED — the file-dialog watchdog (issue #101 / #91).
//
// Twice now a button that asks for a file has done NOTHING on the institute machine: no dialog, no
// error, nothing on screen and nothing in a log. Both times the report could only say "it does
// nothing", and both times the diagnosis had to be guessed from here, 300 km away, on a machine
// where it never happens. #91 was closed with the cause unknown. That is the thing this file fixes:
// not the fault, but the SILENCE around it.
//
// It records every attempt to open a file dialog as a short chain of steps, decides whether a
// dialog actually appeared, and keeps the last few days of that in localStorage — so the evidence
// exists even if the app is restarted before anyone thinks to report it. When an attempt ends with
// NO dialog, `onFailure` fires and the app offers to file it (the feedback route already reaches
// GitHub from that machine).
//
// HOW "a dialog appeared" IS DECIDED, since the app cannot see an OS window: a modal dialog takes
// the keyboard focus away from Chromium, so `window` fires `blur` and `document.hasFocus()` turns
// false. Focus leaving is therefore the positive evidence; nothing else in this path does that. A
// picker that is opened and cancelled still blurs, so a cancel is NOT reported — only "the dialog
// was never there". The three ways that shows up:
//   (a) the promise settles with no files in under RESOLVE_FLOOR ms and focus never left — nobody
//       cancels a dialog that fast, so there was nothing to cancel;
//   (b) nothing has settled and focus never left after NO_DIALOG_GIVE_UP ms;
//   (c) the call rejects, or the native bridge is missing in a build that should have one.
//
// A SLOW dialog is not a missing one (issues #218 and #221, 26.11.2026: on institute PCs the
// Windows dialog behind "Add oligo table" and "+ Folder" appeared, but late). Until then the watch
// gave up listening at 1500 ms and reported "the dialog did not appear", so the report said the
// opposite of what happened and the length of the wait was lost. Now an attempt that has no dialog
// after NO_DIALOG_AFTER ms is recorded as `slow` and the watch keeps listening until the call
// settles: a dialog that turns up later is recorded with the time it took.
import { readJSON, writeJSON } from '../util/localStore'

/** Which button asked. */
export type DialogPurpose = 'open-construct' | 'oligo-table' | 'save-as' | 'sequencing-reads' | 'folder'
/** Which mechanism was used — the whole point of #101 is that these two differ on one machine. */
export type DialogRoute = 'native' | 'input'

export interface DialogStep {
  /** Wall clock, so a report can be read against what the user remembers doing. */
  at: string
  /** Milliseconds since the attempt started. */
  ms: number
  purpose: DialogPurpose
  route: DialogRoute
  /** What happened. `no-dialog` is the finding; everything else is context around it. */
  step:
    | 'requested'
    | 'bridge-missing'
    | 'focus-left'
    | 'slow'
    | 'picked'
    | 'cancelled'
    | 'failed'
    | 'no-dialog'
  detail?: string
}

const KEY = 'seqeditor.dialogWatch.v1'
/** Kept small: this is evidence for a report, not an audit trail. */
const MAX_STEPS = 120
const KEEP_MS = 3 * 24 * 60 * 60 * 1000
/** Under this, "cancelled" cannot be a human — see (a) above. */
export const RESOLVE_FLOOR = 250
/** Focus has not left by now and nothing has settled → the attempt is recorded as `slow`. */
export const NO_DIALOG_AFTER = 1500
/** Delay before showing a subtle "Waiting for Windows dialog..." pill when the OS dialog is slow (issue #218). */
export const PENDING_DIALOG_AFTER = 600
/** Focus has not left by now and nothing has settled → there is no dialog (see (b)), and the app
 *  offers a report. The watch still records a dialog that appears even later. */
export const NO_DIALOG_GIVE_UP = 30_000

/** The `focus-left` detail of a dialog that appeared after the attempt was recorded as slow. */
const LATE_PREFIX = 'the dialog appeared after '
const failureSteps = (steps: DialogStep[]) => steps.filter((s) => s.step === 'no-dialog' || s.step === 'failed' || s.step === 'bridge-missing')

let log: DialogStep[] = []
let loaded = false

/** Native dialogs asked for and not yet answered, counted per button. */
const onItsWay = new Map<DialogPurpose, number>()

/** Currently visible "waiting for OS dialog" state (issue #218), keyed by active attempt token. */
const waitingDialogs = new Map<symbol, DialogPurpose>()
const pendingListeners = new Set<(purpose: DialogPurpose | null) => void>()
function currentPendingDialog(): DialogPurpose | null {
  let last: DialogPurpose | null = null
  for (const p of waitingDialogs.values()) last = p
  return last
}
function notifyPendingDialog(): void {
  const cur = currentPendingDialog()
  for (const fn of pendingListeners) fn(cur)
}

/** Active slow-opening native dialog purpose (after PENDING_DIALOG_AFTER ms), or null. */
export function getPendingDialog(): DialogPurpose | null {
  return currentPendingDialog()
}

/** Subscribe to slow-opening native dialog state so the UI can show a live waiting indicator. */
export function subscribePendingDialog(fn: (purpose: DialogPurpose | null) => void): () => void {
  pendingListeners.add(fn)
  fn(currentPendingDialog())
  return () => {
    pendingListeners.delete(fn)
  }
}

/** Concise status text while waiting for a slow Windows file/folder dialog. */
export function waitingDialogMessage(purpose: DialogPurpose): string {
  if (purpose === 'folder') return 'Waiting for Windows folder dialog...'
  if (purpose === 'save-as') return 'Waiting for Windows save dialog...'
  return 'Waiting for Windows file dialog...'
}

/**
 * Is the native dialog of this button already on its way: asked for, and neither picked, cancelled nor failed?
 * A second click of the same button must ask for nothing. On a PC whose Windows dialog appears after 20 s or more
 * the button was pressed again because nothing showed, and 2 and then 3 dialogs opened at once (issue #221,
 * measured 08.12.2026: 7 of 7 dialogs late, one button pressed twice within 3 s and then three times within 5 s).
 * Only the native route counts: the web build's file input gives no answer a missing dialog could be told from.
 */
export function isDialogOnItsWay(purpose: DialogPurpose): boolean {
  return (onItsWay.get(purpose) ?? 0) > 0
}

function load(): DialogStep[] {
  if (!loaded) {
    log = readJSON<DialogStep[]>(KEY, []).filter((s) => s && typeof s.at === 'string')
    loaded = true
  }
  return log
}

function persist(): void {
  const cutoff = Date.now() - KEEP_MS
  log = log.filter((s) => Date.parse(s.at) >= cutoff).slice(-MAX_STEPS)
  writeJSON(KEY, log)
}

/** Everything recorded in the last three days, oldest first. The age limit is applied on READ as
 *  well as on write (as in errorLog.ts): applied on write alone, a failure from weeks ago rode along
 *  on every report until some file dialog was used again (whole-app review, packet 3). */
export function dialogSteps(): DialogStep[] {
  const cutoff = Date.now() - KEEP_MS
  return load().filter((s) => Date.parse(s.at) >= cutoff)
}

/** True when at least one attempt ended without a dialog, or had none after NO_DIALOG_AFTER ms —
 *  what makes the log worth attaching (a slow dialog is the finding of #218 and #221). */
export function hasDialogFailure(steps: DialogStep[] = dialogSteps()): boolean {
  return failureSteps(steps).length > 0 || steps.some((s) => s.step === 'slow')
}

/** PURE — the log as it goes into an issue: one line per step, newest attempt last. */
export function formatDialogSteps(steps: DialogStep[]): string {
  if (!steps.length) return ''
  return steps
    .map((s) => `${s.at}  +${String(s.ms).padStart(5)}ms  ${s.purpose.padEnd(15)} ${s.route.padEnd(6)} ${s.step}${s.detail ? `  ${s.detail}` : ''}`)
    .join('\n')
}

/**
 * PURE — the one sentence that says what the log shows, which is the part a reader needs first.
 * It is written from the STEPS rather than from the failing call, so a report assembled a day later
 * from storage says the same thing as the toast did at the time.
 */
export function summariseDialogSteps(steps: DialogStep[]): string {
  const failures = failureSteps(steps)
  const slow = steps.filter((s) => s.step === 'slow')
  const late = steps.filter((s) => s.step === 'focus-left' && s.detail?.startsWith(LATE_PREFIX))
  if (!failures.length && !slow.length) return 'No failed or slow file-dialog attempt recorded.'
  const parts: string[] = []
  if (failures.length) {
    const last = failures[failures.length - 1]
    parts.push(`${failures.length} attempt${failures.length === 1 ? '' : 's'} produced no dialog; the last was "${last.purpose}" on the ${last.route} route (${last.step}${last.detail ? `: ${last.detail}` : ''}).`)
  }
  // The length of the wait is the measurement #218 and #221 lacked: it is stated first-hand here.
  if (late.length) {
    const longest = late.reduce((a, b) => (b.ms > a.ms ? b : a))
    parts.push(`${late.length} dialog${late.length === 1 ? '' : 's'} appeared late; the longest wait was ${longest.ms} ms ("${longest.purpose}", ${longest.route} route).`)
  }
  const unseen = slow.length - late.length
  if (unseen > 0) parts.push(`${unseen} attempt${unseen === 1 ? '' : 's'} had no dialog after ${NO_DIALOG_AFTER} ms and none was seen to appear later.`)
  if (failures.length) {
    // THE CONTROL, and it is the most valuable line in the report: an attempt that DID open a dialog
    // in the same session separates "no file dialog works on this machine" from "this one does not".
    // Without it a reader cannot tell a broken app from a broken environment.
    const worked = steps.filter((s) => s.step === 'focus-left')
    parts.push(
      worked.length
        ? `A dialog DID open in the same session (${worked[worked.length - 1].purpose}, ${worked[worked.length - 1].route} route), so dialogs are not blocked outright.`
        : 'No dialog opened at all in what is recorded here.',
    )
  }
  return parts.join(' ')
}

/** The button's own name, for a message the user can match to what they pressed. */
export function describeDialogPurpose(purpose: DialogPurpose): string {
  if (purpose === 'oligo-table') return 'Add oligo table'
  if (purpose === 'open-construct') return 'Open file'
  if (purpose === 'sequencing-reads') return 'Add sequencing reads'
  if (purpose === 'folder') return 'Add folder'
  return 'Save as'
}

type FailureListener = (info: { purpose: DialogPurpose; route: DialogRoute; reason: string }) => void
let onFailure: FailureListener | null = null

/** The app registers what to do when an attempt produced no dialog (offer to report it). */
export function setDialogFailureListener(fn: FailureListener | null): void {
  onFailure = fn
}

/** `window`, but only if it can really carry listeners — tests and odd hosts stub it as a plain
 *  object, and a diagnostic must not be the thing that throws. */
function focusSource(): EventTarget | undefined {
  const w = typeof window === 'undefined' ? undefined : (window as unknown as EventTarget)
  return w && typeof w.addEventListener === 'function' && typeof w.removeEventListener === 'function' ? w : undefined
}

/** Does the page still hold focus? `undefined` when the host cannot say, which is NOT the same as
 *  "no" — an unanswerable question must never be read as evidence of a dialog. */
function pageHasFocus(): boolean | undefined {
  const d = typeof document === 'undefined' ? undefined : (document as { hasFocus?: () => boolean })
  return typeof d?.hasFocus === 'function' ? d.hasFocus() : undefined
}

function record(entry: Omit<DialogStep, 'at'>): void {
  load().push({ at: new Date().toISOString(), ...entry })
  persist()
}

export interface DialogAttempt {
  /** The native bridge was expected and is not there — a diagnosis in itself. */
  bridgeMissing: (detail?: string) => void
  /** Files (or a folder) came back. */
  picked: (count: number, noun?: 'file' | 'folder') => void
  /** The call returned nothing. Whether that is a cancel or a missing dialog is decided here. */
  cancelled: () => void
  /** It threw. */
  failed: (message: string) => void
}

/**
 * Start watching one attempt. Call exactly one of the returned methods when it ends. Until then the
 * watch listens for the dialog: with none after NO_DIALOG_AFTER ms it records `slow`, with none after
 * NO_DIALOG_GIVE_UP ms it reports `no-dialog` — a call that neither returns nor produces a window is
 * the same experience as one that returned nothing, and the user's report ("it does nothing")
 * cannot tell them apart either. A dialog that appears after either mark is still recorded.
 */
export function watchDialog(purpose: DialogPurpose, route: DialogRoute): DialogAttempt {
  const t0 = Date.now()
  let focusLeft = false
  let slow = false
  let done = false
  const since = () => Date.now() - t0

  record({ ms: 0, purpose, route, step: 'requested' })
  if (route === 'native') onItsWay.set(purpose, (onItsWay.get(purpose) ?? 0) + 1)

  const token = Symbol(purpose)
  const clearWaiting = () => {
    if (waitingDialogs.delete(token)) notifyPendingDialog()
  }

  const onBlur = () => {
    if (focusLeft || done) return
    focusLeft = true
    clearWaiting()
    const ms = since()
    record({ ms, purpose, route, step: 'focus-left', ...(slow ? { detail: `${LATE_PREFIX}${ms} ms` } : {}) })
  }
  // `blur` is the event; `hasFocus` is polled once at the deadline because a window that never had
  // focus (an automated run, a background start) cannot lose it, and would otherwise read as proof.
  //
  // Every host API is capability-checked rather than assumed. A watchdog sits INSIDE the save and
  // open paths, so anything it throws breaks the very work it is supposed to be reporting on — and
  // it would break it in exactly the environments that are unusual enough to be worth watching.
  const win = focusSource()
  win?.addEventListener('blur', onBlur, { once: true })

  const fail = (reason: string, step: DialogStep['step'], detail?: string) => {
    record({ ms: since(), purpose, route, step, detail })
    onFailure?.({ purpose, route, reason })
  }

  // Can the absence of a dialog be claimed at this mark? Not when focus left, and not when the page
  // does not hold focus: something else has it (a dialog after all, or a window that never had focus
  // and so cannot lose it), and that is no evidence in either direction.
  const nothingYet = () => !done && !focusLeft && pageHasFocus() !== false
  const pendingTimer =
    route === 'native'
      ? setTimeout(() => {
          if (!nothingYet()) return
          waitingDialogs.set(token, purpose)
          notifyPendingDialog()
        }, PENDING_DIALOG_AFTER)
      : null
  const slowTimer = setTimeout(() => {
    if (!nothingYet()) return
    slow = true
    record({ ms: since(), purpose, route, step: 'slow', detail: `no dialog within ${NO_DIALOG_AFTER} ms; still waiting` })
  }, NO_DIALOG_AFTER)
  const giveUpTimer = setTimeout(() => {
    if (!nothingYet()) return
    fail(`the dialog did not appear within ${NO_DIALOG_GIVE_UP / 1000} s`, 'no-dialog', `nothing happened within ${NO_DIALOG_GIVE_UP} ms`)
  }, NO_DIALOG_GIVE_UP)

  const end = () => {
    if (!done && route === 'native') onItsWay.set(purpose, Math.max(0, (onItsWay.get(purpose) ?? 0) - 1))
    done = true
    clearWaiting()
    win?.removeEventListener('blur', onBlur)
    if (pendingTimer) clearTimeout(pendingTimer)
    clearTimeout(slowTimer)
    clearTimeout(giveUpTimer)
  }

  return {
    bridgeMissing: (detail) => {
      end()
      fail('the native bridge is missing', 'bridge-missing', detail)
    },
    picked: (count, noun = 'file') => {
      end()
      record({ ms: since(), purpose, route, step: 'picked', detail: `${count} ${noun}${count === 1 ? '' : 's'}` })
    },
    cancelled: () => {
      end()
      const ms = since()
      // A cancel is only a cancel if there was something to cancel: focus must have left, or enough
      // time must have passed for a person to have clicked Cancel.
      if (focusLeft || ms >= RESOLVE_FLOOR) {
        record({ ms, purpose, route, step: 'cancelled' })
        return
      }
      fail('the dialog closed instantly without ever taking focus', 'no-dialog', `returned nothing after ${ms} ms, focus never left`)
    },
    failed: (message) => {
      end()
      fail(message, 'failed', message)
    },
  }
}

/** Test/harness seam — forget everything recorded so far. */
export function clearDialogSteps(): void {
  log = []
  onItsWay.clear()
  if (waitingDialogs.size) {
    waitingDialogs.clear()
    notifyPendingDialog()
  }
  loaded = true
  writeJSON(KEY, log)
}
