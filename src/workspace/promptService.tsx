// Imperative text-prompt service (issue #34: creating a primer should pop a small window
// with the name preselected — you just type the new name and press Enter). Provides
// `usePrompt()` → `prompt(opts): Promise<string | null>` (null = cancelled), backed by
// the same ConfirmDialog chrome as the confirm service, with one autofocused input whose
// text is preselected so typing replaces the default immediately (mirrors the Designer
// box-rename FB-22 pattern). Non-React call sites (e.g. OVE right-click onClick handlers)
// capture the fn in a component and await the user's chosen name.
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import ConfirmDialog from './ConfirmDialog'

export interface PromptOptions {
  title: string
  message?: ReactNode
  initialValue?: string
  placeholder?: string
  confirmLabel?: string
  cancelLabel?: string
}

export type PromptFn = (opts: PromptOptions) => Promise<string | null>

// Default (no provider) resolves null so behaviour is a no-op if unwrapped.
const PromptContext = createContext<PromptFn>(async () => null)

export function usePrompt(): PromptFn {
  return useContext(PromptContext)
}

export function PromptProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ opts: PromptOptions; resolve: (v: string | null) => void } | null>(
    null,
  )
  // Uncontrolled input: keep the live value in a ref so Enter / the OK button read it
  // without a re-render per keystroke.
  const valueRef = useRef('')

  const prompt = useCallback<PromptFn>(
    (opts) =>
      new Promise<string | null>((resolve) => {
        valueRef.current = opts.initialValue ?? ''
        setState({ opts, resolve })
      }),
    [],
  )

  const settle = (result: string | null) => {
    state?.resolve(result)
    setState(null)
  }

  const opts = state?.opts
  const commit = () => {
    const v = valueRef.current.trim()
    settle(v || (opts?.initialValue ?? ''))
  }

  return (
    <PromptContext.Provider value={prompt}>
      {children}
      {state && opts && (
        <ConfirmDialog
          open
          title={opts.title}
          message={
            <div>
              {opts.message}
              <input
                className="bp3-input"
                autoFocus
                defaultValue={opts.initialValue ?? ''}
                placeholder={opts.placeholder}
                // Preselect the whole default so a single keystroke replaces it (issue #34 /
                // FB-22): the user only types the new name and hits Enter.
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  valueRef.current = e.target.value
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commit()
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    settle(null)
                  }
                }}
                style={{ width: '100%', marginTop: opts.message ? 8 : 0 }}
                aria-label={opts.title}
              />
            </div>
          }
          actions={[
            { label: opts.confirmLabel ?? 'OK', intent: 'primary', onClick: commit },
            { label: opts.cancelLabel ?? 'Cancel', onClick: () => settle(null) },
          ]}
          onCancel={() => settle(null)}
        />
      )}
    </PromptContext.Provider>
  )
}
