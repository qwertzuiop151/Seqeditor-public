// A dead alignment worker must cost time, not the answer (issue #114).
//
// The distinction these tests pin is the one the app could not make when the failure was reported:
// a worker THREAD that dies (an event, no message, nothing to tell the user) is retried on the main
// thread, while an error MESSAGE from a worker that is alive and refusing is the aligner's own
// answer and is passed through as-is. Re-running the second case would produce the same refusal
// more slowly and hide where it came from.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { runAlignment } from './runAlignment'
import { loggedErrors, clearLoggedErrors } from '../io/errorLog'

type Handler = ((e: unknown) => void) | null

/** The shared shape of the stubs: only what `runAlignment` actually touches. */
class StubWorker {
  onmessage: Handler = null
  onerror: Handler = null
  onmessageerror: Handler = null
  terminated = false
  static behaviour: 'die-before-run' | 'die-mid-run' | 'refuse' | 'answer-nothing' = 'die-before-run'
  postMessage() {
    setTimeout(() => {
      if (StubWorker.behaviour === 'die-before-run') {
        this.onerror?.({ message: '', filename: '', lineno: 0 })
      } else if (StubWorker.behaviour === 'die-mid-run') {
        this.onmessage?.({ data: { type: 'progress', done: 1, total: 2 } })
        this.onerror?.({ message: '', filename: 'align.js', lineno: 12 })
      } else if (StubWorker.behaviour === 'refuse') {
        this.onmessage?.({ data: { type: 'error', message: 'reference is empty' } })
      }
    }, 0)
  }
  terminate() {
    this.terminated = true
  }
}

// A construct and a read taken out of it, long enough that a real alignment is a real result.
const REF = 'ATGCGTACGTTAGCACCTGAGGACTTTCAGGCATACGATTACCGGATCCTAGGCATTTACGGCTATGGCCATTAAGCTTGCCTAGGATCCAAGGTTCACGT'.repeat(3)
const READ = REF.slice(30, 130)
const inputs = [{ id: 'r1', name: 'read one', sequence: READ }]

let memory: Record<string, string>

beforeEach(() => {
  memory = {}
  // errorLog writes through localStorage; node has none, and a diagnostic that silently goes
  // nowhere is exactly what this test exists to rule out.
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => memory[k] ?? null,
      setItem: (k: string, v: string) => {
        memory[k] = v
      },
      removeItem: (k: string) => {
        delete memory[k]
      },
    },
  })
  clearLoggedErrors()
  ;(globalThis as { Worker?: unknown }).Worker = StubWorker
})

afterEach(() => {
  delete (globalThis as { Worker?: unknown }).Worker
})

describe('runAlignment when the worker dies', () => {
  it('still returns a real alignment, computed on the main thread', async () => {
    StubWorker.behaviour = 'die-before-run'
    const res = await runAlignment(REF, inputs, { minSupport: 0, circularReference: false })
    expect(res.reads).toHaveLength(1)
    expect(res.reads[0].identity).toBeGreaterThan(0.99)
  })

  it('says whether the script ever ran — the one thing the event distinguishes', async () => {
    StubWorker.behaviour = 'die-before-run'
    await runAlignment(REF, inputs, { minSupport: 0, circularReference: false })
    const before = loggedErrors().map((e) => e.message).join('\n')
    expect(before).toMatch(/before it ran/)
    expect(before).toMatch(/1 reads, reference \d+ bp/)

    clearLoggedErrors()
    StubWorker.behaviour = 'die-mid-run'
    await runAlignment(REF, inputs, { minSupport: 0, circularReference: false })
    const mid = loggedErrors()
    expect(mid.map((e) => e.message).join('\n')).toMatch(/mid-run/)
    expect(mid[0].where).toBe('align.js:12')
  })

  it('passes an aligner REFUSAL through instead of re-running it', async () => {
    StubWorker.behaviour = 'refuse'
    await expect(runAlignment(REF, inputs, { minSupport: 0 })).rejects.toThrow('reference is empty')
    expect(loggedErrors()).toHaveLength(0)
  })

  it('does not resurrect a run the user cancelled', async () => {
    StubWorker.behaviour = 'die-before-run'
    const ctl = new AbortController()
    const p = runAlignment(REF, inputs, { minSupport: 0, signal: ctl.signal })
    ctl.abort()
    await expect(p).rejects.toThrow('cancelled')
  })
})
