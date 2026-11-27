// The REAL OVE Sequence View, embedded, fed with the sequence data it is given. Every dialog or tool window that shows
// bases with annotations and cut sites uses THIS and never draws them itself: a look-alike drifts from the original, can do less, and leaves
// a person working with two renderings of the same thing in one program.
//
// Consumers: `SelectionSequenceView` (a slice of an open construct, for "Enzymes cutting here" and the silent-mutations window) and the
// junction lines of the Custom cloning window (the ends of two PCR products with N between them, the enzyme of the junction ticked).
//
// It is a PREVIEW: read-only, its own hotkeys off (the host owns the keyboard), and its enzyme filter is applied WITHOUT persisting
// (applyFilterEphemeral) so glancing at a candidate enzyme never rewrites the app-wide cut-site selection. It looks like OUR map, not OVE's
// defaults: no translation tracks, and, when `mirrorFromEditor` is given, the same annotation visibility as that window.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Editor, updateEditor } from '@teselagen/ove'
import { NO_ANNOTATION_LIMITS } from '../editor/noAnnotationLimits'
import store from '../ove/store'
import { getSlice } from '../ove/selectors'
import { oveActions, releaseEditorState } from '../ove/actions'
import { useEnzymeUniverse } from './useEnzymeUniverse'
import { applyFilterEphemeral } from './enzymeFilterController'
import { showSequenceMapOnly } from '../editor/panels'
import { applyPinnedCharWidth, resetTranslationsToDefault, setCharWidth } from '../seqview/oveTranslation'
import { effectiveCharWidth, letterFontSize } from '../seqview/fontSize'
import { pinCharWidth } from '../seqview/pinnedCharWidth'
import { hideSyntheticConstructSource } from '../editor/featureVisibility'
import { offerRename, withdrawRename } from '../editor/renameOnlyAnnotation'
import { atScrollEnd, wheelPixels } from './wheelChain'
import { useHostedEditorName } from './embeddedViewHost'
import { mirroredTracks } from './embeddedViewTracks'

export interface EmbeddedSequenceViewProps {
  /** The editor name of this view: a plain identifier (`[A-Za-z_][\w-]*`), several helpers put it into a CSS selector. */
  viewName: string
  /** What to show: linear data in OVE's own shape (`sequence`, annotation buckets keyed by id). Null shows nothing. */
  sequenceData: Record<string, unknown> | null
  /** Show the same annotation tracks as this window does (View menu), instead of OVE's defaults. */
  mirrorFromEditor?: string
  /** Tracks this view is about (OVE's keys, e.g. `features`): shown whatever `mirrorFromEditor` shows. The cut sites always are: the view
   *  draws only the enzymes it is given. */
  showTracks?: string[]
  /** Enzymes whose cut sites the view shows. */
  enzymeNames: string[]
  /** px; `'fill'` = the rest of a flex column; `'fit'` = as tall as the rows need, up to 60 % of the window. */
  height?: number | 'fill' | 'fit'
  /** Called with the enzyme's name when a cut site is clicked (through OVE's `clickOverrides`; omitted = OVE's own behaviour). */
  onCutsiteClick?: (enzymeName: string) => void
  /** Called with the feature's id when a feature bar is clicked (OVE's `clickOverrides`); the click then does not select. Omitted = OVE's own
   *  behaviour. The Linear map module chooses the features of its slide this way. */
  onFeatureClick?: (featureId: string) => void
  /** Bring this base (0 = first base) to the middle of the view; a new `tick` repeats the jump. */
  focusBp?: { bp: number; tick: number }
  /**
   * A letter size of this view's own (cell width in px, 7 to 30), fixed: the app-wide size neither moves it nor is overwritten by it
   * (pinnedCharWidth.ts). Omitted = the app-wide size, as in a map.
   */
  charWidth?: number
  /** Draw the cut of the enzyme as a strong line (white, thick, edged): for a view that is about the cut. Off by default: OVE's own look. */
  strongCuts?: boolean
  /** 'fit' only: the smallest height the view may shrink to (default 160). */
  fitFloor?: number
  /**
   * 'fit' only: no upper limit. The view is as tall as ALL its rows, so it never scrolls inside itself and only the window around it scrolls (
   * 03.11.2026: no double scrolling). Off by default: the limit (60 % of the window) keeps a long list under the view reachable.
   */
  fitUncapped?: boolean
  /**
   * Draw the N of the data as blank space (a gap between two ends that are shown in one line). The data keep their N, so no site is found across
   * the gap; only what is DRAWN changes. Off by default: an N in a real sequence has to stay visible.
   */
  blankN?: boolean
  /**
   * What Ctrl+C copies when the selection is `sel`, or null to leave the copy to the editor (the bases under the selection, on the strand the
   * selection runs on). For a view that draws only PART of what its annotations stand for: copying a clicked primer must hand over the whole oligo.
   */
  copyOverride?: (sel: { start: number; end: number }) => string | null
  /**
   * Asked when a feature bar is double-clicked, before OVE opens its own "Edit Feature" dialog. The view is read-only, so that dialog greys out
   * every field; a host that can rename what the bar stands for (an oligo of a plan) answers with the function that takes the new name, and the
   * dialog then has a live Name field and Save (renameOnlyAnnotation.ts). null: the bar cannot be renamed, the dialog stays as it is.
   */
  renameFeature?: (feature: { id: string; name: string; type: string }) => ((name: string) => void) | null
  /** Let the editor state go with the component (a view whose name belongs to one plan, not to a window). */
  releaseOnUnmount?: boolean
}

export default function EmbeddedSequenceView({ viewName: givenName, sequenceData, mirrorFromEditor, showTracks, enzymeNames, height = 300, onCutsiteClick, onFeatureClick, focusBp, fitFloor = 160, fitUncapped, charWidth, blankN, strongCuts, copyOverride, renameFeature, releaseOnUnmount }: EmbeddedSequenceViewProps) {
  // The editor name begins with the window this view is mounted in (embeddedViewHost.ts): two windows that were handed the same name, because
  // both were started from one construct, used to share one editor state, and closing that construct emptied the views of both.
  const viewName = useHostedEditorName(givenName)
  const boxRef = useRef<HTMLDivElement>(null)
  const [fitHeight, setFitHeight] = useState(fitFloor === 160 ? 300 : fitFloor + 60)
  // OVE re-measures on a WINDOW resize, not on a container resize: whenever this box changes size, tell it.
  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => window.dispatchEvent(new Event('resize')))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Centre a base: the caret goes there (OVE then scrolls its row into view, at the nearest edge, and the caret line marks the cut), then the
  // row view is moved so that row sits in the middle.
  useEffect(() => {
    if (!focusBp) return
    updateEditor(store, viewName, { caretPosition: focusBp.bp, selectionLayer: { start: -1, end: -1 } })
    let tries = 0
    const id = window.setInterval(() => {
      const root = document.querySelector(`.veEditor.${viewName}`)
      const rv = root?.querySelector('.veRowView') as HTMLElement | null
      const row = root?.querySelector('.veRowViewCaret')?.closest('[data-row-number]') as HTMLElement | null
      if (rv && row) {
        const offset = row.getBoundingClientRect().top - rv.getBoundingClientRect().top
        rv.scrollTop += offset - (rv.clientHeight - row.offsetHeight) / 2
        window.clearInterval(id)
      } else if (++tries > 15) window.clearInterval(id)
    }, 120)
    return () => window.clearInterval(id)
  }, [focusBp?.tick, viewName]) // eslint-disable-line react-hooks/exhaustive-deps

  // 'fit': grow the box by what OVE's row view still scrolls, shrink it by what it leaves empty. Polled, because the rows arrive after OVE's
  // own layout passes; it settles after one step.
  useEffect(() => {
    if (height !== 'fit') return
    const id = window.setInterval(() => {
      const box = boxRef.current
      const rows = box?.querySelector('.veRowView') as HTMLElement | null
      if (!box || !rows) return
      const want = Math.round(box.clientHeight + rows.scrollHeight - rows.clientHeight)
      const next = Math.max(fitFloor, fitUncapped ? want : Math.min(want, Math.round(window.innerHeight * 0.6)))
      setFitHeight((h) => (Math.abs(h - next) > 2 ? next : h))
    }, 400)
    return () => window.clearInterval(id)
  }, [height, fitFloor, fitUncapped])
  // The same enzyme set the app's own windows have (issue #119): the lab's 353, not OVE's 267 defaults, or a list computed on one set and a
  // view drawn from another contradict each other.
  const enzymeUniverse = useEnzymeUniverse()

  // stands in for the array identity of `showTracks` in the effect below
  const showTracksKey = (showTracks ?? []).join('|')

  // declared BEFORE the effect that sets the size: effects run in order, and the size of a pinned view is read from the pin
  useEffect(() => {
    if (charWidth === undefined) return
    return pinCharWidth(viewName, charWidth)
  }, [viewName, charWidth])

  useEffect(() => {
    if (!sequenceData) return
    updateEditor(store, viewName, { readOnly: true, sequenceData })
    showSequenceMapOnly(viewName)
    if (charWidth !== undefined) applyPinnedCharWidth(viewName)
    else setCharWidth(effectiveCharWidth(), viewName)
    // OUR view, not OVE's defaults: no translation tracks, then the tracks the source window shows.
    resetTranslationsToDefault(viewName)
    if (mirrorFromEditor) {
      const vis = (getSlice(mirrorFromEditor) as { annotationVisibility?: Record<string, boolean> } | undefined)?.annotationVisibility
      // Except the tracks this view is ABOUT (embeddedViewTracks.ts): a preview of cut sites under a window whose "Cut sites" switch is
      // off drew no cut at all, while the list beside it counted them.
      for (const [key, on] of mirroredTracks(vis, showTracksKey ? showTracksKey.split('|') : [])) {
        store.dispatch((on ? oveActions.annotationVisibilityShow : oveActions.annotationVisibilityHide)(key, { editorName: viewName }))
      }
    }
    // Display-only, as in a real window: the "synthetic DNA construct" source feature would cover the view with one bar.
    hideSyntheticConstructSource(viewName)
  }, [sequenceData, viewName, mirrorFromEditor, charWidth, showTracksKey])

  // OVE draws a row as text, one string per chunk, and re-draws it whenever its props change: the N are turned into non-breaking spaces (they keep
  // their width, an ordinary space would collapse) after every change of the box. The second pass finds no N left and ends the loop.
  useEffect(() => {
    const box = boxRef.current
    if (!blankN || !box || typeof MutationObserver === 'undefined') return
    const blank = () => {
      for (const text of box.querySelectorAll('.ve-row-item-sequence text')) {
        for (const node of text.childNodes) {
          if (node.nodeType === 3 && node.nodeValue && node.nodeValue.includes('N')) node.nodeValue = node.nodeValue.replace(/N/g, '\u00a0')
        }
      }
    }
    blank()
    const mo = new MutationObserver(blank)
    mo.observe(box, { childList: true, subtree: true, characterData: true })
    return () => mo.disconnect()
  }, [blankN, sequenceData])

  // Ctrl+C inside the view: where the host knows better what the selection stands for, it says so (capture phase, so the editor's own copy does not run).
  // The host's function is read through a ref: it is a new function on every render, and the listener is registered ONCE per view.
  const copyRef = useRef(copyOverride)
  copyRef.current = copyOverride
  const hasCopyOverride = !!copyOverride
  useEffect(() => {
    const box = boxRef.current
    if (!hasCopyOverride || !box) return
    const onCopy = (e: ClipboardEvent) => {
      const sel = (getSlice(viewName) as { selectionLayer?: { start: number; end: number } } | undefined)?.selectionLayer
      if (!sel || sel.start < 0) return
      const text = copyRef.current?.(sel)
      if (text == null) return
      e.clipboardData?.setData('text/plain', text)
      e.preventDefault()
      e.stopPropagation()
    }
    box.addEventListener('copy', onCopy, true)
    return () => box.removeEventListener('copy', onCopy, true)
  }, [hasCopyOverride, viewName])

  // The host's answer is read through a ref, like the copy above: the override object stays the same between renders. The double-click is
  // never taken over: OVE opens its own dialog, which finds the offer made here (or none) for the bar it was opened on.
  const renameRef = useRef(renameFeature)
  renameRef.current = renameFeature
  const hasRename = !!renameFeature
  const doubleClickOverrides = useMemo(
    () =>
      hasRename
        ? {
            featureDoubleClicked: ({ annotation }: { annotation?: { id?: string; name?: string; type?: string } }) => {
              const bar = { id: String(annotation?.id ?? ''), name: annotation?.name ?? '', type: annotation?.type ?? '' }
              const onRename = annotation ? renameRef.current?.(bar) : null
              if (onRename) offerRename({ id: bar.id, name: bar.name, onRename })
              else withdrawRename()
              return false
            },
          }
        : undefined,
    [hasRename],
  )
  useEffect(() => (hasRename ? () => withdrawRename() : undefined), [hasRename])

  useEffect(() => {
    if (!releaseOnUnmount) return
    return () => releaseEditorState(viewName)
  }, [releaseOnUnmount, viewName])

  // A wheel turn goes to the page the moment the view cannot move any further that way, decided on EVERY event (wheelChain.ts). The browser would keep the
  // whole gesture on the view that was scrolled to its end and give the page only the next gesture, after a pause (03.11.2026).
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return // a zoom or a sideways turn is not ours
      const inner = (e.target as Element | null)?.closest?.('.veRowView') as HTMLElement | null
      if (!inner || !box.contains(inner) || !atScrollEnd(inner, e.deltaY)) return // the view can still move: it scrolls itself
      for (let p = box.parentElement; p; p = p.parentElement) {
        const overflowY = getComputedStyle(p).overflowY
        if ((overflowY === 'auto' || overflowY === 'scroll') && !atScrollEnd(p, e.deltaY)) {
          e.preventDefault()
          p.scrollTop += wheelPixels(e, p.clientHeight)
          return
        }
      }
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [])

  // The ticked enzymes ARE the view's cut-site filter. Ephemeral on purpose (see the header).
  const enzymeKey = enzymeNames.join('|')
  useEffect(() => {
    applyFilterEphemeral(
      enzymeNames.map((name) => ({ value: name.toLowerCase(), label: name })),
      store,
      viewName,
    )
    // enzymeKey stands in for the array identity; the names themselves are read above.
  }, [enzymeKey, viewName]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={boxRef}
      className={strongCuts ? 'enzsel-seqview seqview-strong-cuts' : 'enzsel-seqview'}
      style={
        {
          ...(height === 'fill'
            ? { flex: '1 1 0', minHeight: 180, position: 'relative' }
            : { height: height === 'fit' ? fitHeight : height, minHeight: height === 'fit' ? fitHeight : height, position: 'relative' }),
          // the glyph size of a pinned view is scoped to its own box (the rule in index.css reads these variables)
          ...(charWidth !== undefined ? { '--seq-char-width': String(charWidth), '--seq-char-font': String(letterFontSize(charWidth)) } : {}),
        } as CSSProperties
      }
    >
      <Editor
        editorName={viewName}
        additionalEnzymes={enzymeUniverse}
        maxAnnotationsToDisplay={NO_ANNOTATION_LIMITS}
        // The host owns the keyboard: without this OVE registers its command hotkeys (Ctrl+A, Ctrl+F, Ctrl+Z ...) on `document` for this editor
        // too, and typing in the host's search field would act on the view. Same prop the background windows use (issue #31/#32).
        disableEditorHotkeys
        clickOverrides={
          onCutsiteClick || onFeatureClick
            ? {
                // Returning truthy tells OVE to skip its own handler, so the click PICKS the enzyme instead of moving the caret to the cut.
                ...(onCutsiteClick
                  ? {
                      cutsiteClicked: ({ annotation }: { annotation?: { name?: string; restrictionEnzyme?: { name?: string } } }) => {
                        const name = annotation?.restrictionEnzyme?.name || annotation?.name
                        if (!name) return false
                        onCutsiteClick(name)
                        return true
                      },
                    }
                  : {}),
                // the same for a feature bar: the click chooses the feature, it does not select it
                ...(onFeatureClick
                  ? {
                      featureClicked: ({ annotation }: { annotation?: { id?: string | number } }) => {
                        if (annotation?.id === undefined) return false
                        onFeatureClick(String(annotation.id))
                        return true
                      },
                    }
                  : {}),
              }
            : undefined
        }
        doubleClickOverrides={doubleClickOverrides}
        showMenuBar={false}
        ToolBarProps={{ toolList: [] }}
      />
    </div>
  )
}
