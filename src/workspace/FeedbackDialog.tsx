// FB-28 — in-app feedback popup that files a GitHub issue directly via the API (no
// external browser). The user pastes a fine-grained PAT ("Issues: write" on this repo)
// once; it lives in localStorage, not in the build. If no token / the POST fails, a
// clipboard fallback keeps the feedback from being lost. See src/feedback/feedback.ts.
import { useEffect, useState, type CSSProperties } from 'react'
import Overlay from './Overlay'
import { dialogSteps, formatDialogSteps, hasDialogFailure, summariseDialogSteps } from '../io/dialogWatch'
import { formatLoggedErrors, loggedErrors, summariseLoggedErrors } from '../io/errorLog'
import { formatDrags, recordedDrags, summariseDrags } from '../map/dragWatch'
import { collectEnvironmentSnapshot, formatEnvironment, type EnvironmentSnapshot } from '../feedback/environmentSnapshot'
import {
  createIssue,
  buildIssueBody,
  builtInFeedbackToken,
  getFeedbackToken,
  setFeedbackToken,
  getFeedbackReporter,
  setFeedbackReporter,
  currentUa,
  appVersion,
} from '../feedback/feedback'

/**
 * Which token Send uses, and which one it stores. Only a token the user ENTERED is stored: the field starts with the built-in token,
 * and storing that as if typed made it outlive the build, so a later exe with a rotated token went on sending the old one (GitHub 401).
 * An empty field removes the stored token and sends with the build's own (whole-app review, packet 3). `store` '' = remove.
 */
export function tokenToSend(field: string, builtIn: string): { send: string; store: string } {
  const typed = field.trim()
  return { send: typed || builtIn, store: typed === builtIn ? '' : typed }
}

/** A report the app itself proposes — the watchdog fills this in when a file dialog never came. */
export interface FeedbackDraft {
  title: string
  description: string
}

export default function FeedbackDialog({
  open,
  onClose,
  construct,
  draft,
}: {
  open: boolean
  onClose: () => void
  construct?: string
  draft?: FeedbackDraft | null
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [token, setToken] = useState(() => getFeedbackToken())
  const [reporter, setReporter] = useState(() => getFeedbackReporter())
  // The token section starts CLOSED (UI prototype F13, 28.11.2026; the UX review of 09.10. already asked for "a collapsed option"): it
  // opened by itself whenever no token was there, so a first-time user met "Fine-grained PAT" before anything else. Without a token the
  // way that works is Copy to clipboard, and that is the blue button (the one next step).
  const [showToken, setShowToken] = useState(false)
  const shipsToken = !!builtInFeedbackToken()
  const canSend = shipsToken || !!token.trim()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  // The machine, read once when the report is opened (issue #234): it takes about a second (frames are counted), so Send never waits for it.
  const [machine, setMachine] = useState<EnvironmentSnapshot | null>(null)
  useEffect(() => {
    if (!open) return
    let current = true
    setMachine(null)
    void collectEnvironmentSnapshot().then((s) => current && setMachine(s))
    return () => {
      current = false
    }
  }, [open])

  // A proposed report fills the fields ONCE, when it arrives — never overwriting what is being
  // typed. The user edits it like any other report; nothing is sent without their click.
  useEffect(() => {
    if (open && draft) {
      setTitle(draft.title)
      setDescription(draft.description)
    }
  }, [open, draft])

  if (!open) return null

  // The recorded events ride along only when they SAY something (issue #101). An ordinary feature
  // request must not carry a wall of timings, and a "the button does nothing" report must.
  const steps = dialogSteps()
  const attach = hasDialogFailure(steps)
  const errors = loggedErrors()
  const drags = recordedDrags()
  const bodyFor = () =>
    buildIssueBody(description, {
      reporter,
      version: appVersion(),
      ua: currentUa(),
      construct,
      diagnostics: attach ? { summary: summariseDialogSteps(steps), log: formatDialogSteps(steps) } : undefined,
      errors: errors.length ? { summary: summariseLoggedErrors(errors), log: formatLoggedErrors(errors) } : undefined,
      machine: machine ? formatEnvironment(machine) : undefined,
      drags: drags.length ? { summary: summariseDrags(drags), log: formatDrags(drags.slice(-8)) } : undefined,
    })

  const reset = () => {
    setTitle('')
    setDescription('')
    setStatus(null)
  }

  const submit = async () => {
    const t = title.trim()
    if (!t) return setStatus('A title is required.')
    const { send: tok, store } = tokenToSend(token, builtInFeedbackToken())
    setFeedbackToken(store) // a token the user entered, or '' to remove the stored one
    if (!tok) {
      setShowToken(true)
      return setStatus('No GitHub token set. Enter one or use “Copy to clipboard”.')
    }
    setBusy(true)
    setStatus('Sending…')
    try {
      setFeedbackReporter(reporter)
      const issue = await createIssue(tok, t, bodyFor())
      window.toastr?.success(`Issue #${issue.number} created.`, 'Feedback sent')
      reset()
      onClose()
    } catch (err) {
      setStatus(`Sending failed: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const copyFallback = async () => {
    const text = `${title.trim() || '(no title)'}\n\n${bodyFor()}`
    try {
      await navigator.clipboard.writeText(text)
      window.toastr?.success('Report copied to the clipboard.', 'Copied')
    } catch {
      setStatus('Copying failed; select the text manually.')
    }
  }

  return (
    <Overlay onDismiss={onClose}>
      <div style={dialog} className="bp3-dark" role="dialog" aria-label="Feedback">
        <div style={header}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Send feedback</h3>
          <button type="button" className="bp3-button bp3-minimal bp3-icon-cross" aria-label="Close" onClick={onClose} />
        </div>

        <label style={field}>
          <span style={label}>Title</span>
          <input className="bp3-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Summary in one line" autoFocus />
        </label>
        <label style={field}>
          <span style={label}>Description</span>
          <textarea className="bp3-input" value={description} onChange={(e) => setDescription(e.target.value)} rows={5} placeholder="What happened, what was expected, steps to reproduce" style={{ resize: 'vertical', fontFamily: 'inherit' }} />
        </label>
        <label style={field}>
          <span style={label}>Name</span>
          <input className="bp3-input" value={reporter} onChange={(e) => setReporter(e.target.value)} onBlur={() => setFeedbackReporter(reporter)} />
        </label>

        {/* A newcomer has no GitHub token and must not be stopped by one (UX review 09.10., S5-02):
            the way without it is stated first, in one line, and the token stays a collapsed option. */}
        {!shipsToken && !token && (
          <span style={{ fontSize: 12, opacity: 0.75 }}>
            Send creates a GitHub issue and requires a token; Copy to clipboard does not.
          </span>
        )}
        <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => setShowToken((s) => !s)} style={{ alignSelf: 'flex-start' }}>
          {showToken ? '▾' : '▸'} GitHub token {shipsToken ? '(optional; included in this build)' : '(set up once)'}
        </button>
        {showToken && (
          <div style={{ ...field, gap: 4 }}>
            <input className="bp3-input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" />
            <span style={{ fontSize: 11, opacity: 0.6 }}>
              {shipsToken ? 'A token entered here replaces the built-in one; issues are then filed under its account. ' : ''}
              Fine-grained PAT with “Issues: write” on this repository only. Stored unencrypted in this profile and sent only
              to GitHub; revoke it when no longer needed.
            </span>
          </div>
        )}

        {/* Say that something is being attached, and what it is. Sending a machine's log without
            telling the sender would be a surprise in the wrong direction. */}
        {/* F13: what is attached is said in one line; the raw log is folded under it (it filled a third of the dialog). */}
        {(attach || errors.length > 0) && (
          <details style={{ fontSize: 11, opacity: 0.8, border: '1px solid rgba(255,255,255,0.14)', borderRadius: 4, padding: '6px 8px' }}>
            <summary style={{ cursor: 'pointer' }}>Attached diagnostics ({(attach ? 1 : 0) + errors.length})</summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
              {attach && (
                <span>
                  A log of file-dialog attempts is attached.
                  {' '}{summariseDialogSteps(steps)}
                </span>
              )}
              {errors.length > 0 && <span>{summariseLoggedErrors(errors)}; attached.</span>}
            </div>
          </details>
        )}

        {status && <div style={{ fontSize: 12, opacity: 0.85, padding: '4px 0' }}>{status}</div>}

        <div style={footer}>
          <button type="button" className={canSend ? 'bp3-button' : 'bp3-button bp3-intent-primary'} onClick={copyFallback} disabled={busy} title="Copy the report to the clipboard (no token or network needed)">
            Copy to clipboard
          </button>
          <div style={{ flex: 1 }} />
          <button type="button" className="bp3-button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {/* Issue #175: the name is how reports are told apart, so Send waits for it. Copy to
              clipboard stays open: it files nothing under anyone's account. */}
          <button type="button" className={canSend ? 'bp3-button bp3-intent-primary' : 'bp3-button'} onClick={submit} disabled={busy || !reporter.trim()} title={reporter.trim() ? (canSend ? undefined : 'Send requires a GitHub token') : 'Enter a name to send'}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </Overlay>
  )
}

const dialog: CSSProperties = { width: 520, maxWidth: '92vw', background: '#1b1f26', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, color: '#e8ecf2', boxShadow: '0 12px 40px rgba(0,0,0,0.6)' }
const header: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }
const field: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3 }
const label: CSSProperties = { fontSize: 11, opacity: 0.6 }
const footer: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }
