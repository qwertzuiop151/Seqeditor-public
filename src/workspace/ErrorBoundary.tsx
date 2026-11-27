// A wall around one window, so a render error in it cannot empty the app.
//
// Measured 2026-08-31: `src/` contained no `componentDidCatch` and no `getDerivedStateFromError`
// anywhere. React's documented behaviour with no boundary is to unmount the WHOLE tree — so a
// single bad render in one construct's window took every other open construct with it, unsaved work
// included, and left a blank screen with nothing to report. It is the one defect this review turned
// up in the "silent loss" class rather than the "hard to find" class.
//
// TWO LEVELS, on purpose:
//   - one per document window, so the blast radius is that window and the others keep their state;
//   - one around the app as the backstop, for an error thrown outside any window (the top bar, a
//     dialog, the workspace itself).
//
// It RECORDS through `recordHandledError` (io/errorLog.ts), the same log the feedback dialog
// attaches to an issue — so the next report carries the stack instead of "it went blank". It never
// re-throws and never reloads: what the user needs at that moment is the other windows.
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { recordHandledError } from '../io/errorLog'
import { CHROME_BORDER, CHROME_MUTED, CHROME_TEXT } from '../ui/chromeColors'

interface Props {
  /** What broke, in the user's words — a window title, or "the workspace". */
  what: string
  children: ReactNode
}

interface State {
  message: string | null
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { message: null }

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error) }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The COMPONENT STACK is the half that says where, and React discards it as soon as this
    // returns — so it is folded into the recorded stack rather than left to the global handler,
    // which never sees a caught error at all.
    recordHandledError(`render failed in ${this.props.what}: ${error.message}`, {
      where: this.props.what,
      stack: `${error.stack ?? ''}\n--- component stack ---${info.componentStack ?? ''}`,
    })
  }

  render(): ReactNode {
    const { message } = this.state
    if (message === null) return this.props.children
    return (
      <div style={box}>
        <strong style={{ color: CHROME_TEXT }}>{this.props.what} could not be displayed.</strong>
        <div style={{ color: CHROME_MUTED, fontSize: 12, marginTop: 6 }}>
          Other windows are unaffected. The error is recorded and included in the next feedback
          report.
        </div>
        <pre style={pre}>{message}</pre>
        {/* Retrying is offered because a render error is often about the state of one moment (a
            half-loaded construct, a selection that has just moved) and a second attempt succeeds.
            Nothing is discarded either way. */}
        <button type="button" className="bp3-button bp3-small" onClick={() => this.setState({ message: null })}>
          Try again
        </button>
      </div>
    )
  }
}

const box: React.CSSProperties = {
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'center',
  gap: 4,
  padding: 20,
  overflow: 'auto',
}

const pre: React.CSSProperties = {
  margin: '10px 0',
  padding: 8,
  maxWidth: '100%',
  maxHeight: 160,
  overflow: 'auto',
  fontSize: 11,
  color: CHROME_MUTED,
  border: `1px solid ${CHROME_BORDER}`,
  borderRadius: 4,
  whiteSpace: 'pre-wrap',
}
