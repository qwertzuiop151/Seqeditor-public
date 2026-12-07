// FB-28 — in-app feedback → a GitHub issue, WITHOUT opening an external browser.
//
// The app POSTs directly to the GitHub REST API using a token the user pastes ONCE into
// the feedback dialog (stored in localStorage, NOT baked into the distributed build). Use
// a FINE-GRAINED PAT scoped to "Issues: write" on ONLY this repo — then even a leaked
// token can at most create issues here, nothing else. Fallbacks (clipboard / pre-filled
// browser URL) cover the no-token / offline / blocked cases so feedback is never lost.
//
// At the institute an in-app fetch to api.github.com works: Electron/Chromium uses the
// Windows cert store and trusts the institute's intercepting CA (unlike git/npm, which
// carry their own CA bundles) — so the network is not the blocker, only auth is.

import { readString, writeString, removeKey } from '../util/localStore'

export const FEEDBACK_REPO = { owner: 'qwertzuiop151', repo: 'Seqeditor-public' }
const TOKEN_KEY = 'seqeditor.githubToken.v1'
const REPORTER_KEY = 'seqeditor.feedbackReporter.v1'

declare const __APP_VERSION__: string
/** Baked in at build time from `.env.local` (see vite.config.ts). '' in a normal clone. */
declare const __FEEDBACK_TOKEN__: string
export function appVersion(): string {
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'
}

/**
 * The token the app will send with. What the USER typed wins over the one built into this exe:
 * the built-in exists so a tester needs no setup, and a person who has their own token must be
 * able to file issues under their own name without a rebuild.
 */
export function getFeedbackToken(): string {
  return readString(TOKEN_KEY, '') || builtInFeedbackToken()
}

/** Whether this build ships a token, i.e. whether the dialog has to ask for one at all. */
export function builtInFeedbackToken(): string {
  return typeof __FEEDBACK_TOKEN__ !== 'undefined' ? __FEEDBACK_TOKEN__ : ''
}
export function setFeedbackToken(token: string): void {
  const t = token.trim()
  if (t) writeString(TOKEN_KEY, t)
  else removeKey(TOKEN_KEY)
}

/**
 * Who is writing (issue #155). Every issue is created with the token stored in the app, so GitHub
 * names the token's owner as author for every person using it; the name typed here is the only
 * thing that tells two reporters apart. Remembered per installation; the dialog's Send needs it (issue #175).
 */
export function getFeedbackReporter(): string {
  return readString(REPORTER_KEY, '')
}
export function setFeedbackReporter(name: string): void {
  const n = name.trim()
  if (n) writeString(REPORTER_KEY, n)
  else removeKey(REPORTER_KEY)
}

export interface IssueContext {
  version?: string
  /** The name the reporter gave (issue #155); omitted from the footer when empty. */
  reporter?: string
  ua?: string
  construct?: string
  /** What the file-dialog watchdog recorded (issue #101). Attached only when it has something to
   *  say — see `hasDialogFailure` — so ordinary reports stay readable. */
  diagnostics?: { summary: string; log: string }
  /** Uncaught errors the app recorded (src/io/errorLog.ts), when there are any. */
  errors?: { summary: string; log: string }
  /** The machine as it was when the report was opened (feedback/environmentSnapshot.ts), issue #234. */
  machine?: { summary: string; log: string }
  /** The selection drags of the last days with what the pointer and the page did (map/dragWatch.ts), issue #234. */
  drags?: { summary: string; log: string }
}

// PURE: enrich the user's text with app/environment context for triage.
//
// The diagnostics block goes ABOVE the environment footer and is folded into a <details> element:
// GitHub renders it collapsed, so the report still reads as the user wrote it, while the machine's
// own account of what happened is one click away and cannot be lost in the retelling. Its SUMMARY
// stays outside the fold — a log nobody opens is a log nobody reads.
export function buildIssueBody(userText: string, ctx: IssueContext = {}): string {
  const lines = [userText.trim()]
  if (ctx.diagnostics) {
    lines.push(
      '',
      '---',
      '**File-dialog log** (automatic)',
      '',
      ctx.diagnostics.summary,
      '',
      '<details><summary>Full event log</summary>',
      '',
      '```',
      ctx.diagnostics.log,
      '```',
      '',
      '</details>',
    )
  }
  if (ctx.errors) {
    lines.push(
      '',
      '---',
      '**Uncaught errors** (automatic)',
      '',
      ctx.errors.summary,
      '',
      '<details><summary>Details</summary>',
      '',
      '```',
      ctx.errors.log,
      '```',
      '',
      '</details>',
    )
  }
  if (ctx.machine) lines.push(...foldedBlock('Machine', ctx.machine.summary, ctx.machine.log))
  if (ctx.drags) lines.push(...foldedBlock('Selection drags', ctx.drags.summary, ctx.drags.log))
  lines.push('', '---')
  if (ctx.reporter?.trim()) lines.push(`Reported by: ${ctx.reporter.trim()}`)
  lines.push(`SeqEditor ${ctx.version ?? appVersion()}`)
  if (ctx.construct) lines.push(`Open construct: ${ctx.construct}`)
  if (ctx.ua) lines.push(`Environment: ${ctx.ua}`)
  return lines.join('\n')
}

// PURE: a titled block of an automatic account, its sentence outside the fold and its numbers inside.
function foldedBlock(title: string, summary: string, log: string): string[] {
  return ['', '---', `**${title}** (automatic)`, '', summary, '', '<details><summary>Details</summary>', '', '```', log, '```', '', '</details>']
}

// PURE: a pre-filled "New Issue" URL — the no-token browser fallback.
export function feedbackIssueUrl(title: string, body: string): string {
  const { owner, repo } = FEEDBACK_REPO
  const q = new URLSearchParams({ title, body, labels: 'feedback' })
  return `https://github.com/${owner}/${repo}/issues/new?${q.toString()}`
}

export interface CreatedIssue {
  url: string
  number: number
}

// POST the issue via the GitHub API — fully in-app, no browser. Throws on failure with a
// user-readable message (auth hints on 401/403).
export async function createIssue(token: string, title: string, body: string): Promise<CreatedIssue> {
  const { owner, repo } = FEEDBACK_REPO
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title, body, labels: ['feedback'] }),
  })
  if (!res.ok) {
    let msg = `GitHub ${res.status}`
    try {
      const j = (await res.json()) as { message?: string }
      if (j?.message) msg = `${msg}: ${j.message}`
    } catch {
      /* no JSON body */
    }
    if (res.status === 401 || res.status === 403) msg += '. Token invalid or lacking the "Issues: write" permission?'
    throw new Error(msg)
  }
  const j = (await res.json()) as { html_url: string; number: number }
  return { url: j.html_url, number: j.number }
}

export function currentUa(): string {
  try {
    return navigator.userAgent
  } catch {
    return ''
  }
}
