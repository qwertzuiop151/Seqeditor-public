// Measures a tool window's natural content size on mount and asks the workspace to grow the window
// so everything fits without the user resizing. Runs in useLayoutEffect (before paint → no flash);
// it finds the largest overflow among the content + its scrollable descendants and reports how much
// bigger the window needs to be. One-shot: after fitting, the internal scroll still handles anything
// larger than the canvas.
import { useLayoutEffect, useRef, type ReactNode } from 'react'

export default function FitToContent({
  onFit,
  children,
}: {
  onFit: (extraWidth: number, extraHeight: number) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Measure the tool's MAIN scroll area only (marked `data-fit-scroll`); intentionally-capped
    // inner boxes (a long-sequence box, the gel's horizontal scroll) keep their own scroll and must
    // NOT drive the window size. Fall back to the wrapper if the tool didn't mark one.
    const scroll = el.querySelector<HTMLElement>('[data-fit-scroll]') ?? el
    const extraW = Math.max(0, scroll.scrollWidth - scroll.clientWidth)
    const extraH = Math.max(0, scroll.scrollHeight - scroll.clientHeight)
    if (extraW > 4 || extraH > 4) onFit(extraW, extraH)
    // Only on mount — the whole point is a ONE-OFF fit; the user is free to resize afterwards,
    // and re-running on onFit's identity would fight them.
  }, [])
  return (
    <div ref={ref} style={{ width: '100%', height: '100%' }}>
      {children}
    </div>
  )
}
