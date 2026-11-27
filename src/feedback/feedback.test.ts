import { describe, it, expect } from 'vitest'
import { buildIssueBody, feedbackIssueUrl, FEEDBACK_REPO } from './feedback'

describe('buildIssueBody', () => {
  // The footer LABELS are part of the product's English surface — this test used to
  // assert "Umgebung: X" and so pinned the one German label that had shipped. The user's own text is
  // passed through verbatim in whatever language they wrote it.
  it('keeps the user text and appends a context footer', () => {
    const body = buildIssueBody('  Der Button tut nichts  ', { version: '1.6.1', ua: 'X', construct: 'pDC128' })
    expect(body.startsWith('Der Button tut nichts')).toBe(true)
    expect(body).toContain('---')
    expect(body).toContain('SeqEditor 1.6.1')
    expect(body).toContain('Open construct: pDC128')
    expect(body).toContain('Environment: X')
  })
  it('omits optional context lines when absent', () => {
    const body = buildIssueBody('kurz', { version: '1.6.1' })
    expect(body).toContain('SeqEditor 1.6.1')
    expect(body).not.toContain('Open construct')
    expect(body).not.toContain('Environment')
    expect(body).not.toContain('Reported by')
  })
  // issue #155: every issue arrives under the token owner's account, so the typed name is the only
  // way to tell two reporters apart. It heads the footer; blank means no line at all.
  it('names the reporter in the footer when given', () => {
    const body = buildIssueBody('GreenGate please', { version: '2.13.1', reporter: '  Max  ' })
    expect(body).toContain('---\nReported by: Max\nSeqEditor 2.13.1')
    expect(buildIssueBody('x', { version: '1', reporter: '   ' })).not.toContain('Reported by')
  })

  // issue #101: what the machine recorded travels WITH the report, because the two reports that
  // mattered ("the button does nothing") contained everything the user could see and nothing that
  // could be diagnosed.
  it('carries the recorded evidence, folded, with the summary left visible', () => {
    const body = buildIssueBody('add table does nothing', {
      version: '1.35.0',
      diagnostics: { summary: '1 attempt produced no dialog', log: 'line one\nline two' },
      errors: { summary: '2 uncaught errors recorded: boom (2×)', log: 'boom' },
    })
    // The user's own words stay first — the evidence is an appendix, not the report.
    expect(body.startsWith('add table does nothing')).toBe(true)
    expect(body).toContain('1 attempt produced no dialog')
    expect(body).toContain('<details><summary>Full event log</summary>')
    expect(body).toContain('line two')
    expect(body).toContain('2 uncaught errors recorded: boom (2×)')
    // …and the footer still ends the body, so its position never depends on what was attached.
    expect(body.trimEnd().endsWith('SeqEditor 1.35.0')).toBe(true)
  })

  it('an ordinary report carries neither block', () => {
    const body = buildIssueBody('please add a dark ladder', { version: '1.35.0' })
    expect(body).not.toContain('<details>')
    expect(body).not.toContain('automatic')
  })
})

describe('feedbackIssueUrl', () => {
  it('builds a pre-filled new-issue URL for this repo with a feedback label', () => {
    const url = feedbackIssueUrl('Titel & mehr', 'Body zeile 1\nzeile 2')
    expect(url.startsWith(`https://github.com/${FEEDBACK_REPO.owner}/${FEEDBACK_REPO.repo}/issues/new?`)).toBe(true)
    // properly URL-encoded
    const q = new URL(url).searchParams
    expect(q.get('title')).toBe('Titel & mehr')
    expect(q.get('body')).toBe('Body zeile 1\nzeile 2')
    expect(q.get('labels')).toBe('feedback')
  })
})
