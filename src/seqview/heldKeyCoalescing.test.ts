// Drift guard for the held-key fix (issue #121, 2026-08-30).
//
// Holding a key used to show NOTHING until it was released (zero shown),
// and you had to guess when enough had been deleted. Measured in the packaged v1.59.0 with
// Windows-side key repeat (dev/harness/typing-held-key-os-repeat.cjs): 30 keys over 1017 ms
// produced TWO distinct screen states and one 1462 ms stretch with no frame at all. Windows repeats
// into Chromium's input queue at ~30/s and does not wait for the page, while one edit on a 10.9 kb
// construct costs ~215 ms, so the queue grows about three times faster than it drains.
//
// The fix lives in the OVE patch, because that is where the key handlers are: the presses
// ACCUMULATE, and a commit takes everything that piled up, no more often than the previous commit
// actually took (_tgCommitDue / _tgCommitMs). Three things about it are easy to undo by accident
// and each one silently restores a different half of the bug, so each is pinned here:
//
//   1. the coalescer exists at all;
//   2. the flush is scheduled on a TIMER as well as on a frame — with requestAnimationFrame alone
//      an occluded window gets no frames and the edit never happens at all (measured: one Backspace
//      deleted nothing, the sequence stayed at 10 896 bp);
//   3. the throttle is the MEASURED cost of the last commit, not a constant — a fixed 60 ms batched
//      nothing, because one edit takes longer than that, so every key committed alone: 30 commits
//      of one base each, ~7 s for a 1 s hold, which is slower than doing nothing.
//   4. the next commit is released by a PAINTED FRAME (_tgPainted), with a project rule kept underneath it
//      as the fallback. Measured 2026-08-31 on pDC011: waiting a whole commit again made the cycle
//      ~180 ms of which half was the wait, i.e. 4.6 steps/s for a rate the eye reads as steps
//      rather than motion. The frame is what the wait is FOR, so it is what it waits for; deleting
//      the flag alone would silently halve the step rate again while every other assertion here
//      still passed.
//
// It also catches the #38 stale-patch footgun: a checked-in patch that node_modules never received
// ships an exe with the old behaviour while the repo looks fixed.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const PATCH = resolve(root, 'vendor/ove/index.es.js')
const BUNDLE = resolve(root, 'node_modules/@teselagen/ove/index.es.js')

/** The three load-bearing marks, each named by what breaks when it is gone. */
const MARKS: Array<[string, RegExp]> = [
  ['the coalescer itself', /_tgFlushPending/],
  ['the batched delete', /_tgDeleteN/],
  ['the batched insert', /_tgInsertStr/],
  ['a timer beside the frame, so an unpainted window still edits', /setTimeout\(run,\s*32\)/],
  ['the throttle is the measured commit cost', /Math\.max\(60,\s*this\._tgCommitMs\)/],
  ['a painted frame releases the next commit', /this\._tgPainted\s*\|\|\s*now - this\._tgLastCommit/],
  ['and the paint flag is re-armed on a frame after each commit', /this\._tgPainted = false;/],
]

describe('held-key coalescing must survive in the patch AND in the installed bundle', () => {
  const patch = readFileSync(PATCH, 'utf8')

  for (const [what, re] of MARKS) {
    it(`the OVE fork source carries ${what}`, () => {
      expect(re.test(patch)).toBe(true)
    })
  }

  it('the INSTALLED bundle carries all of it (catches an unapplied patch)', () => {
    if (!existsSync(BUNDLE)) return // dependency-free checkout: the patch assertions above stand
    const bundle = readFileSync(BUNDLE, 'utf8')
    for (const [what, re] of MARKS) {
      expect(re.test(bundle), `installed bundle is missing: ${what}`).toBe(true)
    }
  })

  it('the key handlers ACCUMULATE rather than editing inline (both paths)', () => {
    if (!existsSync(BUNDLE)) return
    const bundle = readFileSync(BUNDLE, 'utf8')
    // Backspace: the press adds to the pending count and asks whether a commit is due.
    expect(/_tgPendingDelete \+= 1;\s*\n\s*yield this\._tgCommitDue\(\)/.test(bundle)).toBe(true)
    // A typed base: the character joins the pending run instead of being inserted on its own.
    expect(/_tgPendingInsert \+= _tgLiveChar;\s*\n\s*yield this\._tgCommitDue\(\)/.test(bundle)).toBe(true)
  })
})
