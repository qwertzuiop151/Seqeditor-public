// BL-11 — measure a container's pixel size via ResizeObserver.
//
// OVE passes a `height` prop to panels but derives width per-panel from the DOM,
// so the custom map self-measures both dimensions from its own container ref.
// This keeps the map decoupled from OVE's dimension plumbing.
import { useLayoutEffect, useRef, useState } from 'react'

export interface Size {
  width: number
  height: number
  /**
   * Width INSIDE any vertical scrollbar (`clientWidth`), whereas `width` is the border box.
   * Size an svg off `width` in a vertically scrolling container and it comes out ~15px too wide,
   * which produces a permanent horizontal scrollbar — measured in the issue #47 base map.
   */
  clientWidth: number
  clientHeight: number
}

export function useElementSize<T extends HTMLElement>(): [React.RefObject<T>, Size] {
  const ref = useRef<T>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0, clientWidth: 0, clientHeight: 0 })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      setSize((prev) =>
        prev.width === r.width &&
        prev.height === r.height &&
        prev.clientWidth === el.clientWidth &&
        prev.clientHeight === el.clientHeight
          ? prev
          : { width: r.width, height: r.height, clientWidth: el.clientWidth, clientHeight: el.clientHeight },
      )
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return [ref, size]
}
