// Styled hover tooltip for the OVE Sequence Map (author 2026-07-12).
//
// OVE's row view only has a native <title> — plain text, unstyleable, ~1s browser
// delay. We drive our own <FeatureTooltip> instead (the SAME component the custom
// Circular/Linear maps use — a project rule), via event delegation: on mousemove we
// find the hovered feature/primer element (OVE tags each `<g>` with `data-id` and
// a `veRowViewFeature`/`veRowViewPrimer` class), look the record up in the store,
// and show the tooltip after a short delay. It then follows the cursor.
//
// Pure frontend — no OVE bundle patch. OVE's native <title> is left in place as a
// graceful fallback; if it shows as a duplicate after ~1s we can suppress it.

import { useEffect, useRef, useState } from 'react'
import { getSeqData } from '../ove/selectors'
import { useEditorName } from '../editor/editorNameContext'
import FeatureTooltip, { type HoverState } from '../map/FeatureTooltip'
import { toMapAnnotation, type AnnotationKind } from '../map/annotations'

// Short enough to feel snappy, long enough to not flicker while sweeping across.
const SHOW_DELAY_MS = 80

type RawRec = Parameters<typeof toMapAnnotation>[0]
type SeqDataRecords = { features?: Record<string, RawRec>; primers?: Record<string, RawRec> }

export default function SequenceMapTooltip() {
  const editorName = useEditorName()
  const [hover, setHover] = useState<HoverState | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shownId = useRef<string | null>(null) // annotation currently displayed
  const pendingId = useRef<string | null>(null) // annotation the delay is waiting on

  useEffect(() => {
    // Every window mounts its own tooltip with a document-wide listener; it answers only for elements
    // of ITS OWN map. Ids are not unique across documents (`sbd:<offset>`), so another window's
    // annotation looked up here showed this document's record (whole-app review packet 3).
    const ownRoot = `.veEditor.${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(editorName) : editorName}`
    const reset = () => {
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
      pendingId.current = null
      shownId.current = null
      setHover((h) => (h ? null : h))
    }

    const onMove = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      const el = target?.closest?.(
        '.veRowViewFeature[data-id], .veRowViewPrimer[data-id]',
      ) as HTMLElement | null
      if (!el || !el.closest(ownRoot)) return reset()
      const id = el.getAttribute('data-id')
      if (!id) return reset()

      const kind: AnnotationKind = el.classList.contains('veRowViewPrimer') ? 'primer' : 'feature'
      const sd = getSeqData(editorName) as SeqDataRecords | undefined
      const raw = kind === 'primer' ? sd?.primers?.[id] : sd?.features?.[id]
      if (!raw) return reset()

      const ann = toMapAnnotation(raw, kind)
      const { clientX, clientY } = e

      // Already shown → follow the cursor, and drop a delay started for a neighbour the cursor has
      // left again, or it would switch the tooltip to that neighbour (whole-app review packet 3).
      if (shownId.current === id) {
        if (timer.current) {
          clearTimeout(timer.current)
          timer.current = null
        }
        pendingId.current = null
        setHover({ ann, clientX, clientY })
        return
      }
      // New target → (re)start the show delay.
      if (pendingId.current !== id) {
        pendingId.current = id
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          shownId.current = id
          setHover({ ann, clientX, clientY })
        }, SHOW_DELAY_MS)
      }
    }

    document.addEventListener('mousemove', onMove)
    return () => {
      document.removeEventListener('mousemove', onMove)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [editorName])

  return <FeatureTooltip hover={hover} />
}
