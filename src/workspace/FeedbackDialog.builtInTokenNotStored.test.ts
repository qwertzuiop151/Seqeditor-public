// Send in the feedback dialog stores only a token the user entered; the token built into the exe is read from the build each time.
//
// Whole-app review packet 3, workspace-bars-and-dialogs-03 = app-root-util-ui-feedback-06: the field starts with the built-in token,
// and Send stored it as if typed. A later build with a rotated token went on sending the stored old one (GitHub 401), and clearing the
// field could not remove it: Send stopped at "No GitHub token set" first. The decision is the pure `tokenToSend`, used by submit().
import { describe, expect, it } from 'vitest'
import { tokenToSend } from './FeedbackDialog'

describe('tokenToSend(field, built-in token)', () => {
  it('the field left at the built-in token: send it, store nothing', () => {
    expect(tokenToSend('BUILTIN_A', 'BUILTIN_A')).toEqual({ send: 'BUILTIN_A', store: '' })
  })

  it('a token the user typed: send and store it', () => {
    expect(tokenToSend('  github_pat_own  ', 'BUILTIN_A')).toEqual({ send: 'github_pat_own', store: 'github_pat_own' })
    expect(tokenToSend('github_pat_own', '')).toEqual({ send: 'github_pat_own', store: 'github_pat_own' })
  })

  it('the field cleared: the stored token is removed and the build\'s token is used', () => {
    expect(tokenToSend('', 'BUILTIN_B')).toEqual({ send: 'BUILTIN_B', store: '' })
  })

  it('no token anywhere: nothing to send', () => {
    expect(tokenToSend('  ', '')).toEqual({ send: '', store: '' })
  })
})
