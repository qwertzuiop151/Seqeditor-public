// The REAL OVE Sequence View, embedded — showing ONLY the selected stretch.
//
// Replaces `SelectionBaseMap`, which hand-drew bases, ticks and feature arrows into an SVG that
// merely LOOKED like the sequence map. The objection (raised repeatedly): a look-alike drifts from the
// original, can less, and leaves you working with two different renderings of the same thing inside
// one program. So this mounts OVE's own `<Editor>`.
//
// IT IS AN EXCERPT, NOT THE WHOLE CONSTRUCT (2026-07-26, after seeing the first version):
// the first attempt fed the preview the entire plasmid and merely SCROLLED it to the selection, to
// keep the ruler in absolute coordinates. Wrong: the dialog is about the selected region, so the view
// must contain the selected region and nothing else. The absolute range is stated in the dialog title
// instead — the ruler here counts 1..N from the start of the selection.
//
// What that buys, and what it costs:
//   · the cut ticks, bases, feature arrows and the ruler are all drawn by OVE from the sliced data —
//     nothing here converts a cut position into a pixel, so a tick cannot land on the wrong base;
//   · features are CLIPPED to the selection with `clipToRange`, so one crossing the boundary is drawn
//     up to the edge (and an origin-spanning selection stitches its two pieces in the right order);
//   · a recognition site that straddles the selection boundary is NOT found in a slice of the selection
//     alone, while the dialog's list (computed on the whole construct) does count its cut. Since
//     29.11.2026 the dialog passes a `stretch` grown to hold the whole site of every ticked cut
//     (`previewStretch`), and the selection is marked inside it.
//
// It is a PREVIEW: read-only, its own hotkeys off (the dialog owns the keyboard), and its enzyme
// filter is applied WITHOUT persisting (applyFilterEphemeral) so glancing at a candidate enzyme never
// rewrites the app-wide cut-site selection.
import { useMemo } from 'react'
import { getSeqData, getSlice } from '../ove/selectors'
import { rangeLength, selectedBases } from '../util/rangeGeometry'
import EmbeddedSequenceView from './EmbeddedSequenceView'
import { clipBucket, type AnnotationBucket } from './clipAnnotations'
import { sourceShowsTrack } from './embeddedViewTracks'

/**
 * The editor name of the preview belonging to `sourceEditorName`.
 *
 * Derived, not random: one preview per source window, so re-opening the dialog reuses the same slice
 * instead of leaking a new one per invocation. Plain identifier characters only — several helpers put
 * an editor name into a CSS selector and refuse anything else (hence `-enzsel`, not `::enzsel`).
 *
 * This is the name HANDED to the embedded view. The view puts the window it is mounted in in front of it (embeddedViewHost.ts), so the
 * "Enzymes cutting here" dialog of a window and a Silent mutations window started from it no longer share one editor state.
 */
export const previewEditorName = (sourceEditorName: string) => `${sourceEditorName}-enzsel`

// Re-expressing an annotation bucket in slice coordinates is `clipBucket` (clipAnnotations.ts, pure and tested there).
type Bucket = AnnotationBucket

/** OVE's key of the feature track, where the preview marks are drawn. */
const FEATURE_TRACK = ['features']

/**
 * A stretch to paint into the preview, in CONSTRUCT coordinates (0-based inclusive; start > end is
 * allowed and wraps). Used to show what an edit WOULD do before it is applied — see the silent
 * mutations window (2026-08-27: a preview of what would change and where the
 * cut site is, perhaps with the changed bases coloured).
 *
 * Deliberately expressed as ordinary annotations rather than a new drawing layer: OVE already draws
 * annotations, and a second renderer over the same bases is the look-alike this project keeps
 * removing. They are clipped into slice coordinates exactly like the real ones.
 */
export interface PreviewMark {
  start: number
  end: number
  name: string
  color: string
}

interface Props {
  /** The window whose construct and selection are being inspected. */
  sourceEditorName: string
  /** The selection to show (0-based inclusive; `start > end` = across the origin, and valid). */
  selection: { start: number; end: number }
  /** Enzymes whose cut sites the preview should show — the dialog's ticked set. */
  enzymeNames: string[]
  /** Height of the embedded view: px; `'fill'` = take the rest of a flex column (the dialog); `'fit'`
   *  = as tall as the selected stretch needs, up to 60 % of the window (a scrolling tool body).
   *  The view used to be a fixed height, so a long selection scrolled inside it while the window
   *  around it stood half empty (module review 2026-10-11). */
  height?: number | 'fill' | 'fit'
  /** Extra stretches to paint on top — a preview of an edit that has not been applied. */
  marks?: PreviewMark[]
  /**
   * Called with the enzyme's name when a CUT SITE in the preview is clicked (2026-08-27:
   * a cut site clicked in the silent-mutation live map is
   * added to the selection). Omitted = OVE's own behaviour (select the cut position), unchanged.
   *
   * Through OVE's `clickOverrides` prop, which is the documented route for intercepting a click on
   * an annotation — never DOM hit-testing the sequence map, which is a dead end (module catalog).
   */
  onCutsiteClick?: (enzymeName: string) => void
  /** Bring this base (slice coordinates, 0 = first selected base) to the MIDDLE of the view; a new
   *  `tick` repeats the jump to the same base (2026-10-11: picking an enzyme should centre
   *  the row it cuts in). */
  focusBp?: { bp: number; tick: number }
  /**
   * A wider stretch to show around the selection (construct coordinates, 0-based inclusive, may wrap), e.g. grown so that a cut site
   * reaching over an edge of the selection is whole in the view ("Enzymes cutting here", 29.11.2026). The selection is then marked inside
   * it as a bar named after its range, so the added bases are told apart from the selected ones. Omitted = the selection itself.
   * `focusBp` counts from the start of this stretch.
   */
  stretch?: { start: number; end: number }
}

/** The bar that marks the selection inside a wider stretch: neutral grey, so it is not read as one of the construct's own features. */
const SELECTION_MARK_COLOR = '#9aa5b1'

export default function SelectionSequenceView({ sourceEditorName, selection, enzymeNames, height = 300, marks, onCutsiteClick, focusBp, stretch }: Props) {
  const viewName = previewEditorName(sourceEditorName)
  // what the view holds: the stretch when one is given, else the selection
  const { start, end } = stretch ?? selection
  const widened = !!stretch && (stretch.start !== selection.start || stretch.end !== selection.end)
  const allMarks = useMemo(
    () => [
      ...(marks ?? []),
      ...(widened ? [{ start: selection.start, end: selection.end, name: `Selection ${selection.start + 1}-${selection.end + 1}`, color: SELECTION_MARK_COLOR }] : []),
    ],
    [marks, widened, selection.start, selection.end],
  )
  const marksCount = allMarks.length
  // Marks as an annotation bucket, keyed so a changed base and its site cannot collide.
  const marksBucket = useMemo(() => {
    const out: Bucket = {}
    allMarks.forEach((m, i) => {
      const id = `seqedit-mark-${i}`
      out[id] = { id, name: m.name, start: m.start, end: m.end, color: m.color, type: 'misc_feature' }
    })
    return out
  }, [allMarks])

  // The slice: the selected bases plus every annotation clipped into slice coordinates. Linear, because a cut-out piece of a plasmid has two
  // ends: marking it circular would let OVE look for sites across a junction that does not exist.
  const sliced = useMemo(() => {
    const src = getSeqData(sourceEditorName) as { sequence?: string; name?: string; features?: Bucket; primers?: Bucket; parts?: Bucket } | undefined
    const sequence = src?.sequence ?? ''
    if (!sequence) return null
    const seqLen = sequence.length
    const bases = selectedBases(sequence, { start, end })
    if (!bases) return null
    // The marks are drawn as features, so with marks the feature track is shown whatever the source window shows (`showTracks` below).
    // A window that has its features switched off still gets only the marks: its own features stay out, as it shows them.
    const sourceFeatures = marksCount === 0 || sourceShowsTrack((getSlice(sourceEditorName) as { annotationVisibility?: Record<string, boolean> }).annotationVisibility, 'features')
    return {
      name: `${src?.name || 'selection'} ${start + 1}-${end + 1}`,
      sequence: bases,
      circular: false,
      features: {
        ...(sourceFeatures ? clipBucket(src?.features, start, end, seqLen) : {}),
        // The preview marks last, so they win an id collision against a real feature: they are what the window is currently about.
        ...clipBucket(marksBucket, start, end, seqLen),
      },
      primers: clipBucket(src?.primers, start, end, seqLen),
      parts: clipBucket(src?.parts, start, end, seqLen),
      expectedLength: rangeLength(start, end, seqLen),
    }
  }, [sourceEditorName, start, end, marksBucket, marksCount])

  return (
    <EmbeddedSequenceView
      viewName={viewName}
      sequenceData={sliced}
      mirrorFromEditor={sourceEditorName}
      showTracks={marksCount > 0 ? FEATURE_TRACK : undefined}
      enzymeNames={enzymeNames}
      height={height}
      onCutsiteClick={onCutsiteClick}
      focusBp={focusBp}
    />
  )
}
