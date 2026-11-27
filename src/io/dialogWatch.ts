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
//   (b) nothing has settled and focus never left after NO_DIALOG_AFTER ms;
//   (c) the call rejects, or the native bridge is missing in a build that should have one.
import { readJSON, writeJSON } from '../util/localStore'

/** Which button asked. */
export type DialogPurpose = 'open-construct' | 'oligo-table' | 'save-as' | 'sequencing-reads'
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
/** Focus has not left by now and nothing has settled → there is no dialog (see (b)). */
export const NO_DIALOG_AFTER = 1500

let log: DialogStep[] = []
let loaded = false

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

/** True when at least one attempt ended without a dialog — what makes the log worth attaching. */
export function hasDialogFailure(steps: DialogStep[] = dialogSteps()): boolean {
  return steps.some((s) => s.step === 'no-dialog' || s.step === 'failed' || s.step === 'bridge-missing')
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
  const failures = steps.filter((s) => s.step === 'no-dialog' || s.step === 'failed' || s.step === 'bridge-missing')
  if (!failures.length) return 'No failed file-dialog attempt recorded.'
  const last = failures[failures.length - 1]
  // THE CONTROL, and it is the most valuable line in the report: an attempt that DID open a dialog
  // in the same session separates "no file dialog works on this machine" from "this one does not".
  // Without it a reader cannot tell a broken app from a broken environment.
  const worked = steps.filter((s) => s.step === 'focus-left')
  const control = worked.length
    ? `A dialog DID open in the same session (${worked[worked.length - 1].purpose}, ${worked[worked.length - 1].route} route), so dialogs are not blocked outright.`
    : 'No dialog opened at all in what is recorded here.'
  return `${failures.length} attempt${failures.length === 1 ? '' : 's'} produced no dialog; the last was "${last.purpose}" on the ${last.route} route (${last.step}${last.detail ? `: ${last.detail}` : ''}). ${control}`
}

/** The button's own name, for a message the user can match to what they pressed. */
export function describeDialogPurpose(purpose: DialogPurpose): string {
  if (purpose === 'oligo-table') return 'Add oligo table'
  if (purpose === 'open-construct') return 'Open file'
  if (purpose === 'sequencing-reads') return 'Add sequencing reads'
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
  /** Files came back. */
  picked: (count: number) => void
  /** The call returned nothing. Whether that is a cancel or a missing dialog is decided here. */
  cancelled: () => void
  /** It threw. */
  failed: (message: string) => void
}

/**
 * Start watching one attempt. Call exactly one of the returned methods when it ends. If none is
 * called and focus never left, the timer reports it as `no-dialog` — a call that neither returns
 * nor produces a window is the same experience as one that returned nothing, and the user's report
 * ("it does nothing") cannot tell them apart either.
 */
export function watchDialog(purpose: DialogPurpose, route: DialogRoute): DialogAttempt {
  const t0 = Date.now()
  let focusLeft = false
  let done = false
  const since = () => Date.now() - t0

  record({ ms: 0, purpose, route, step: 'requested' })

  const onBlur = () => {
    if (focusLeft) return
    focusLeft = true
    record({ ms: since(), purpose, route, step: 'focus-left' })
  }
  // `blur` is the event; `hasFocus` is polled once at the deadline because a window that never had
  // focus (an automated run, a background start) cannot lose it, and would otherwise read as proof.
  //
  // Every host API is capability-checked rather than assumed. A watchdog sits INSIDE the save and
  // open paths, so anything it throws breaks the very work it is supposed to be reporting on — and
  // it would break it in exactly the environments that are unusual enough to be worth watching.
  const win = focusSource()
  win?.addEventListener('blur', onBlur, { once: true })

  const cleanup = () => {
    win?.removeEventListener('blur', onBlur)
    clearTimeout(timer)
  }

  const fail = (reason: string, step: DialogStep['step'], detail?: string) => {
    record({ ms: since(), purpose, route, step, detail })
    onFailure?.({ purpose, route, reason })
  }

  const timer = setTimeout(() => {
    if (done || focusLeft) return
    if (pageHasFocus() === false) return // something else has the focus — a dialog, after all
    done = true
    cleanup()
    fail('the dialog did not appear', 'no-dialog', `nothing happened within ${NO_DIALOG_AFTER} ms`)
  }, NO_DIALOG_AFTER)

  const end = () => {
    done = true
    cleanup()
  }

  return {
    bridgeMissing: (detail) => {
      end()
      fail('the native bridge is missing', 'bridge-missing', detail)
    },
    picked: (count) => {
      end()
      record({ ms: since(), purpose, route, step: 'picked', detail: `${count} file${count === 1 ? '' : 's'}` })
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
  loaded = true
  writeJSON(KEY, log)
}
