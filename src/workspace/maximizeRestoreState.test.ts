// Restore after maximizing from a minimized strip returns to the floating size once the window was re-maximized another way
// (review finding workspace-windows-and-documents-15).
import { describe, it, expect } from 'vitest'
import { maximizeToggled, minimizeToggled, raised } from './useDocWindows'

type W = { minimized: boolean; maximized: boolean; restoreMaximized?: boolean; preMaxMinimized?: boolean; z: number }
const start: W = { minimized: false, maximized: true, z: 1 }

describe('maximize / minimize / restore', () => {
  it('maximize on the minimized strip, Restore, minimize button, Restore: ends floating', () => {
    let w = minimizeToggled(start) // '_' on a maximized window
    w = maximizeToggled(w) // maximize button on the strip
    w = maximizeToggled(w) // Restore: back to the strip (FB-36)
    expect(w).toMatchObject({ minimized: true, maximized: false })
    w = minimizeToggled(w) // '_' brings it back maximized (it was maximized before minimizing)
    expect(w).toMatchObject({ minimized: false, maximized: true })
    w = maximizeToggled(w) // Restore
    expect(w).toMatchObject({ minimized: false, maximized: false })
  })

  it('the same through a pill click', () => {
    let w = minimizeToggled(start)
    w = maximizeToggled(w)
    w = maximizeToggled(w)
    w = raised(w, 5)
    expect(w).toMatchObject({ minimized: false, maximized: true })
    expect(maximizeToggled(w)).toMatchObject({ minimized: false, maximized: false })
  })

  it('FB-36 still holds: maximize from the strip and Restore goes back to the strip', () => {
    const strip: W = { minimized: true, maximized: false, z: 1 }
    expect(maximizeToggled(maximizeToggled(strip))).toMatchObject({ minimized: true, maximized: false })
  })
})
