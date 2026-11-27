// What can be checked about the boundary without a DOM — which is the two halves that decide
// whether it does its job, plus the wiring.
//
// The vitest environment here is `node` (vite.config.ts) and React error boundaries do not run
// under `renderToString` at all, so a real mount-and-throw is NOT available in this suite. Rather
// than pretend, the contract is split: the pure parts are asserted here, the wiring is checked on
// the source, and that the app still renders with the wrapper in place is measured live in the
// packaged build (dev/harness/help-and-hotkeys-in-packaged-build.cjs). Stating where the coverage
// stops is the point — a test file that looks like it proves the boundary catches errors, and does
// not, is worse than none.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ErrorBoundary from './ErrorBoundary'

const SRC = resolve(__dirname, '..')

vi.mock('../io/errorLog', () => ({ recordHandledError: vi.fn() }))
const { recordHandledError } = await import('../io/errorLog')

describe('what the boundary derives from a thrown value', () => {
  it('takes the message from an Error', () => {
    expect(ErrorBoundary.getDerivedStateFromError(new Error('boom'))).toEqual({ message: 'boom' })
  })

  it('survives a thrown non-Error, because a throw can be anything', () => {
    // `throw 'x'` and `throw {}` are legal, and a boundary that itself throws while handling one
    // takes the whole tree down — the exact failure it exists to prevent.
    expect(ErrorBoundary.getDerivedStateFromError('plain string')).toEqual({ message: 'plain string' })
    expect(ErrorBoundary.getDerivedStateFromError(undefined).message).toBe('undefined')
  })

  it('an empty message is still a caught error, not a healthy render', () => {
    // The fallback renders on `message !== null`; an Error with an empty message must not read as
    // "nothing was caught" (the same absence-as-value trap as issue #97).
    expect(ErrorBoundary.getDerivedStateFromError(new Error('')).message).toBe('')
  })
})

describe('what it records', () => {
  it('names the window and folds the COMPONENT STACK into the recorded stack', () => {
    const boundary = new ErrorBoundary({ what: 'pDC128', children: null })
    const error = new Error('cannot read length of undefined')
    error.stack = 'Error: cannot read length\n    at LinearMap'
    boundary.componentDidCatch(error, { componentStack: '\n    in LinearMap\n    in DocPane' })

    expect(recordHandledError).toHaveBeenCalledTimes(1)
    const [message, detail] = vi.mocked(recordHandledError).mock.calls[0]
    expect(message).toContain('pDC128')
    expect(message).toContain('cannot read length of undefined')
    expect(detail?.where).toBe('pDC128')
    // React discards the component stack the moment componentDidCatch returns, and the global
    // error handler never sees a CAUGHT error — so if it is not folded in here it is gone.
    expect(detail?.stack).toContain('in LinearMap')
    expect(detail?.stack).toContain('at LinearMap')
  })
})

describe('the boundary is actually in the tree', () => {
  const workspace = readFileSync(join(SRC, 'workspace/Workspace.tsx'), 'utf8')

  it('every document window is wrapped, titled by the window it protects', () => {
    expect(workspace).toContain('<ErrorBoundary what={')
    // The fallback names the window, so "which one broke" is answered on screen rather than in a log.
    expect(workspace).toMatch(/<ErrorBoundary what=\{d\.title \|\| '[^']+'\}>/)
  })

  it('the wrapper is INSIDE the window frame, not around it', () => {
    // Wrapping the DocWindow itself would take the title bar and the close button with it — the
    // user could then neither read which window failed nor get rid of it.
    const open = workspace.indexOf('<ErrorBoundary')
    const frame = workspace.lastIndexOf('<DocWindow', open)
    expect(frame).toBeGreaterThan(-1)
    expect(open).toBeGreaterThan(frame)
  })
})
