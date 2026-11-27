// Escape closes the TOPMOST dialog, also after the owner of the dialog underneath has re-rendered (whole-app review 22.11.2026,
// findings workspace-windows-and-documents-02 and enzymes-dialogs-and-panels-17).
//
// The Workspace re-renders on its own (every 1.5 s while an alignment or design window is open) and hands the Enzymes panel a new
// `onClose` arrow each time. The overlay's effect depended on that function, so every re-render took the panel off the stack and pushed it
// again, behind the dialog that had opened on top of it: Escape in "New enzyme" then closed the whole panel and the typed form with it.
//
// The real Overlay.tsx is mounted with react-dom on a DOM stand-in (headlessDomForComponentTests.ts: no jsdom in this repo, no window may
// open). That module has to be imported first: it installs the stand-in before react-dom loads.
import { mount, pressKey, settled } from './headlessDomForComponentTests'
import { describe, expect, it } from 'vitest'
import { memo, useState, type ReactElement } from 'react'
import Overlay from './Overlay'

const log: string[] = []
let rerenderOwner: () => void = () => {}
let openInner: () => void = () => {}

// The Enzymes panel: its overlay takes `onClose` from the owner; "New enzyme" opens later, inside it (EnzymePanel.tsx).
function PanelLike({ onClose }: { onClose: () => void }) {
  const [inner, setInner] = useState(false)
  openInner = () => setInner(true)
  return (
    <Overlay onDismiss={onClose} variant="top">
      <div>{inner && <Overlay onDismiss={() => log.push('inner')}><span>new enzyme</span></Overlay>}</div>
    </Overlay>
  )
}
// The Workspace: an inline arrow, new on every render.
function NestedOwner() {
  const [, setN] = useState(0)
  rerenderOwner = () => setN((n) => n + 1)
  return <PanelLike onClose={() => log.push('outer')} />
}

// A confirm that lives in another subtree (ConfirmProvider sits above the Workspace) and is opened over a dialog of the Workspace.
const confirmDismiss = () => log.push('confirm')
const ConfirmHost = memo(function ConfirmHost({ show }: { show: boolean }) {
  return show ? <Overlay onDismiss={confirmDismiss}><span>confirm</span></Overlay> : null
})
function SiblingOwner({ showConfirm }: { showConfirm: boolean }) {
  const [, setN] = useState(0)
  rerenderOwner = () => setN((n) => n + 1)
  return (
    <div>
      <Overlay onDismiss={() => log.push('outer')}><span>annotate primers</span></Overlay>
      <ConfirmHost show={showConfirm} />
    </div>
  )
}

function pressEscape(): string {
  log.length = 0
  pressKey('Escape')
  return log.join(',')
}

async function mounted(first: ReactElement, then: (render: (el: ReactElement) => Promise<void>) => Promise<void>, check: () => Promise<void>) {
  const { render, unmount } = await mount(first)
  try {
    await then(render)
    await check()
  } finally {
    await unmount()
  }
}

describe('Escape closes only the topmost overlay', () => {
  it('a dialog nested in a panel: also after the owner of the panel re-rendered', async () => {
    await mounted(<NestedOwner />, async () => { await settled(() => openInner()) }, async () => {
      expect(pressEscape()).toBe('inner') // control: right after opening
      await settled(() => rerenderOwner())
      expect(pressEscape()).toBe('inner')
    })
  })

  it('a confirm from another subtree over a dialog: also after the owner of the dialog re-rendered', async () => {
    await mounted(<SiblingOwner showConfirm={false} />, (render) => render(<SiblingOwner showConfirm />), async () => {
      expect(pressEscape()).toBe('confirm')
      await settled(() => rerenderOwner())
      expect(pressEscape()).toBe('confirm')
    })
  })

  it('Escape calls the dismiss function of the latest render', async () => {
    // The handler is read at the time of the key press: a dialog whose owner passes a new function must not keep calling the first one.
    let which = 'first'
    function Owner() {
      const [, setN] = useState(0)
      rerenderOwner = () => setN((n) => n + 1)
      const tag = which
      return <Overlay onDismiss={() => log.push(tag)}><span>dialog</span></Overlay>
    }
    await mounted(<Owner />, async () => {}, async () => {
      which = 'second'
      await settled(() => rerenderOwner())
      expect(pressEscape()).toBe('second')
    })
  })
})
