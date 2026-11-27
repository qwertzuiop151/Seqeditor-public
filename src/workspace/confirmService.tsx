// Imperative confirmation service (author 2026-07-14: destructive actions must
// ask first). Provides `useConfirm()` → `confirm(opts): Promise<boolean>`, backed
// by the styled ConfirmDialog. Lets non-React call sites (e.g. OVE right-click menu
// item onClick handlers) pop a consistent confirm and await the user's choice.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import ConfirmDialog from './ConfirmDialog'

export interface ConfirmOptions {
  title: string
  message: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

export type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>

// Default (no provider) resolves true so behaviour is unchanged if unwrapped.
const ConfirmContext = createContext<ConfirmFn>(async () => true)

export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext)
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ opts: ConfirmOptions; resolve: (b: boolean) => void } | null>(
    null,
  )

  const confirm = useCallback<ConfirmFn>(
    (opts) => new Promise<boolean>((resolve) => setState({ opts, resolve })),
    [],
  )

  const settle = (result: boolean) => {
    state?.resolve(result)
    setState(null)
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <ConfirmDialog
          open
          title={state.opts.title}
          message={state.opts.message}
          actions={[
            {
              label: state.opts.confirmLabel ?? 'OK',
              intent: state.opts.danger ? 'danger' : 'primary',
              autoFocus: true,
              onClick: () => settle(true),
            },
            { label: state.opts.cancelLabel ?? 'Cancel', onClick: () => settle(false) },
          ]}
          onCancel={() => settle(false)}
        />
      )}
    </ConfirmContext.Provider>
  )
}
