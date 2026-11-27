// A small modal confirmation dialog (BL: safety confirmations against accidental
// data loss, author 2026-07-14). Generic: a title, a message, and a row of action
// buttons. Styled to match the app's dark chrome; the backdrop click resolves to
// the cancel action (the last/rightmost button by convention is Cancel).
import type { ReactNode } from 'react'
import Overlay from './Overlay'

export interface ConfirmAction {
  label: string
  onClick: () => void
  /** Blueprint intent for colour: 'primary' | 'success' | 'danger' | undefined. */
  intent?: 'primary' | 'success' | 'danger'
  /** Visual emphasis — the default focused button. */
  autoFocus?: boolean
}

export default function ConfirmDialog({
  open,
  title,
  message,
  actions,
  onCancel,
}: {
  open: boolean
  title: string
  message: ReactNode
  actions: ConfirmAction[]
  onCancel: () => void
}) {
  if (!open) return null
  const intentClass = (i?: ConfirmAction['intent']) =>
    i === 'primary'
      ? 'bp3-intent-primary'
      : i === 'success'
        ? 'bp3-intent-success'
        : i === 'danger'
          ? 'bp3-intent-danger'
          : ''
  return (
    <Overlay onDismiss={onCancel}>
      <div className="confirm-dialog bp3-dark" role="alertdialog" aria-label={title}>
        <h3 className="confirm-dialog__title">{title}</h3>
        <div className="confirm-dialog__message">{message}</div>
        <div className="confirm-dialog__actions">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              className={`bp3-button ${intentClass(a.intent)}`}
              autoFocus={a.autoFocus}
              onClick={a.onClick}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </Overlay>
  )
}
