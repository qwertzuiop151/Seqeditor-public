// The error log attaches what it recorded to every feedback report. An entry older than the keep
// window must not be attached, even when nothing new was recorded since (issues #141-#148 all
// carried a worker error from five weeks earlier, because the age limit only ran on write).
import { describe, it, expect, beforeEach } from 'vitest'
import { installLocalStorageMock } from '../enzymes/localStorageMock'
import { loggedErrors, recordHandledError } from './errorLog'

const KEY = 'seqeditor.errorLog.v1'
const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000).toISOString()

beforeEach(() => installLocalStorageMock())

describe('error log age limit', () => {
  it('drops entries past the keep window on READ, with no new error recorded', () => {
    localStorage.setItem(KEY, JSON.stringify([
      { at: daysAgo(35), kind: 'worker', message: 'old' },
      { at: daysAgo(1), kind: 'worker', message: 'recent' },
    ]))
    expect(loggedErrors().map((e) => e.message)).toEqual(['recent'])
  })

  it('still records, and keeps what is inside the window', () => {
    localStorage.setItem(KEY, JSON.stringify([{ at: daysAgo(35), kind: 'worker', message: 'old' }]))
    recordHandledError('new')
    expect(loggedErrors().map((e) => e.message)).toEqual(['new'])
  })
})
