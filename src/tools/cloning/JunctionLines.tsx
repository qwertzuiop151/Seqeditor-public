// The junctions of a plan, one line each, in the REAL embedded sequence view: the end of the PCR product on the left, N between,
// the end of the PCR product on the right, the enzyme of the junction ticked so its cut sites are drawn. The two ends that complement each
// other stand next to each other, and every oligo is drawn over its whole length, to its last base (junctionLine.ts; issue #237), cut into what its stretches are for.
// A part made by overlap extension has a row of its own in the same area, in the order of the ring: the junction into the part, the part (its PCR product with the outer primers, the tiles on their strands and the
// overlaps they share, overlapExtensionLine.ts), the junction out of it (30.11.2026: the part has a row of its own, as every pair of overlapping primers has one).
import { lazy, Suspense, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { JUNCTION_PILL } from '../../ui/ringDrawing'
import { revealClearOfPinnedBars } from '../revealClearOfPinnedBars'
import { toolMuted } from '../toolWindowStyles'
import type { CloningPlan, Junction } from './cloningTypes'
import OverlapSideSwitch from './OverlapSideSwitch'
import PartLabelButton from './PartLabelButton'
import { labelledPartsOf, partLabel, segmentsOfName, type NameSegment } from './partLabels'
import { requestPickPart } from './pickRequest'
import { CLONING_CHAR_WIDTH, junctionLine, primerAtRange, renamableOligoOfBar, type JunctionLine } from './junctionLine'
import { overlapExtensionLine } from './overlapExtensionLine'
import type { PartAnnotation } from './partAnnotations'
import { carriedHosts, junctionListOrder, OWN_BASES_LEGEND } from './cloningViewModel'
import { isNamedByList } from './primerNames'
import { useIsShownJunction, useRevealRequest } from './shownJunction'

// Lazy: the view drags the editor's store graph (and its stylesheet) into whatever imports it, and the node test environment cannot parse that.
const EmbeddedSequenceView = lazy(() => import('../../enzymes/EmbeddedSequenceView'))

const rowTitle: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 2 }

/** The field that names a junction by its bases: the look of the field of its seam on the ring of the parts (ringDrawing.ts JUNCTION_PILL), stronger while the ring shows this junction. */
const pillStyle = (active: boolean): CSSProperties => ({
  display: 'inline-block',
  fontFamily: JUNCTION_PILL.mono,
  fontWeight: 700,
  fontSize: 15,
  letterSpacing: 2,
  color: JUNCTION_PILL.text,
  background: active ? JUNCTION_PILL.fillLifted : JUNCTION_PILL.fill,
  border: `${active ? 2 : 1.6}px solid ${active ? JUNCTION_PILL.strokeActive : JUNCTION_PILL.stroke}`,
  borderRadius: 6,
  padding: '1px 8px',
})

/** The title of a row: for a junction the field with its bases (the same field as on the ring), then the parts it joins and the note; `data-junction-plan-pill` is where the line from the ring ends. */
export function RowTitle({ title, note, pill, afterPart, segments, overlap }: { title: string; note: string; pill: string | null; afterPart: number | undefined; segments?: readonly NameSegment[]; overlap?: RowOverlap }) {
  const active = useIsShownJunction(afterPart)
  const told = !!segments?.some((s) => 'part' in s)
  return (
    <div style={rowTitle}>
      {pill && (
        <span data-junction-plan-pill={afterPart} style={pillStyle(active)}>
          {pill}
        </span>
      )}
      {told ? (
        // the parts are told by their labels (PCR 1 | PCR 2): the full name is the tooltip of a label, a click picks the part (its card is the detail window)
        <span style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {segments!.map((s, i) =>
            'part' in s ? (
              <PartLabelButton key={i} label={s.part.label} name={s.part.name} onPick={() => requestPickPart(s.part.id)} />
            ) : s.text.trim() ? (
              <span key={i} style={{ opacity: 0.6 }}>
                {s.text.trim()}
              </span>
            ) : null,
          )}
        </span>
      ) : (
        <span style={{ fontWeight: 600 }}>{title}</span>
      )}
      <span style={toolMuted}>{note}</span>
      {overlap && <OverlapSideSwitch junction={overlap.junction} leftLabel={overlap.leftLabel} rightLabel={overlap.rightLabel} chosen={overlap.chosen} onChoose={overlap.onChoose} />}
    </div>
  )
}

/** The switch of the side of a Gibson overlap in the title of its row: the labels of the two parts the junction lies between. */
export interface RowOverlap {
  junction: Pick<Junction, 'overlapOn' | 'canBeOn' | 'cannotBeOn' | 'weakOn'>
  leftLabel: string
  rightLabel: string
  chosen: 'left' | 'right' | undefined
  onChoose: (side: 'left' | 'right' | null) => void
}

/**
 * The frame of a row. The row of the junction the ring shows has a light ground and a bar at its left edge, and comes into view when the seam was picked (not when it is only pointed at). The frame subscribes to its own
 * answer and holds the row as children it is given, so that a change of the shown junction re-renders the frame and not the sequence view inside it.
 */
export function RowFrame({ afterPart, children }: { afterPart: number | undefined; children: ReactNode }) {
  const shown = useIsShownJunction(afterPart)
  const request = useRevealRequest(afterPart)
  const seen = useRef(request)
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (request === seen.current) return
    seen.current = request
    // clear of the bar that stays at the top of the plan: the title line of the row must not come to rest under it
    if (request > 0 && frame.current) revealClearOfPinnedBars(frame.current)
  }, [request])
  return (
    <div ref={frame} data-shown-junction={shown ? 'true' : undefined} style={{ paddingLeft: 3, borderRadius: 3, ...(shown ? { background: 'rgba(255,255,255,0.045)', boxShadow: 'inset 3px 0 0 #ffffff' } : null) }}>
      {children}
    </div>
  )
}

/** One row of the area: a junction, or a part made by overlap extension. A row without a line says why in `reason`. */
interface Row {
  key: string
  viewName: string
  title: string
  note: string
  line: JunctionLine | null
  reason: string
  /** The bases of the junction (the overhang) or the length of its overlap, for the field in front of the title; none for the row of a part. */
  pill: string | null
  /** The place in the list of the part a junction row follows (what the ring and the line to it go by). */
  afterPart?: number
  /** A junction row draws the enzyme of the junction and the cut in strong lines, and blanks its N; the row of a part made by overlap extension is a whole product, as tall as its rows. */
  junction: boolean
  /** The title told by the labels of the parts in it (PCR 1 | PCR 2); none where the list names no part of it. */
  segments?: NameSegment[]
  /** Gibson: the side of the overlap, to choose or release. */
  overlap?: RowOverlap
}

export default function JunctionLines({
  plan,
  binding,
  listNames,
  onRenamePrimer,
  parts = [],
  overlapPins,
  onOverlapSide,
  overlapChoosable,
}: {
  plan: CloningPlan
  binding: Map<string, number>
  /** The names the chosen list gives the oligos it holds, by bases (primerNames.ts listNamesByBases): such an oligo is not renamed here. */
  listNames: ReadonlyMap<string, string>
  onRenamePrimer: (sequence: string, name: string) => void
  /** The parts of the list with the annotations of their sources: the row of a part made by overlap extension carries them as the assembly map does. */
  parts?: readonly { id: string; name?: string; madeBy?: string; annotations?: PartAnnotation[] }[]
  /** Gibson: the amplicon the user chose to carry the overlap of a junction, by the id of the part the junction follows, how to choose or release one, and whether it can be chosen at all. */
  overlapPins?: Record<string, string>
  onOverlapSide?: (partId: string, side: 'left' | 'right' | null) => void
  overlapChoosable?: boolean
}) {
  const carried = useMemo(() => carriedHosts(plan), [plan])
  const labelled = useMemo(() => labelledPartsOf(parts, new Set(carried.keys())), [parts, carried])
  const rows = useMemo(() => {
    const out: Row[] = []
    plan.junctions.forEach((j, i) => {
      // along the ring: the junction into a part, the part, the junction out of it. A junction follows a part, so the row of a part made by overlap extension stands in front of the junction that follows it
      const part = plan.parts.find((p) => p.index === j.index)
      const made = part && plan.made?.find((m) => m.mode === 'overlap' && m.id === part.id)
      const oe = made ? overlapExtensionLine(plan, made, parts) : null
      if (made && oe) {
        out.push({ key: `oe-${made.id}`, viewName: `cc-overlap-extension-${made.id.replace(/[^\w-]/g, '_')}`, title: made.name, note: `overlap extension, assembled from ${made.oligos.length} oligos, ${oe.sequence.length} bp`, line: oe, reason: '', junction: false, pill: null, segments: labelled.filter((p) => p.id === made.id).map((p) => ({ part: p })) })
      }
      const r = junctionLine(plan, j, binding)
      // the two parts the junction lies between, by their place in the list (the junction follows part `afterPart`): the labels of the switch of its overlap
      const li = j.afterPart
      const ri = li === undefined || !parts.length ? undefined : (li + 1) % parts.length
      const lp = li === undefined ? undefined : parts[li]
      const rp = ri === undefined ? undefined : parts[ri]
      const pinned = lp ? overlapPins?.[lp.id] : undefined
      out.push({
        key: `junction-${i}`,
        viewName: `cc-junction-${i}`,
        title: `${j.leftPart} | ${j.rightPart}`,
        pill: j.kind === 'overhang' ? j.sequence : `${j.sequence.length} nt`,
        afterPart: j.afterPart,
        note: `${j.kind === 'overhang' ? 'overhang' : 'overlap'}${j.enzyme ? `, ${j.enzyme}` : ''}`,
        line: r.ok ? r.line : null,
        reason: r.ok ? '' : r.reason,
        junction: true,
        segments: [...segmentsOfName(j.leftPart, labelled), { text: ' | ' }, ...segmentsOfName(j.rightPart, labelled)],
        overlap:
          overlapChoosable && onOverlapSide && li !== undefined && ri !== undefined && lp && rp && j.kind === 'overlap'
            ? {
                junction: j,
                leftLabel: partLabel(li, { madeBy: lp.madeBy, carried: carried.has(lp.id) }),
                rightLabel: partLabel(ri, { madeBy: rp.madeBy, carried: carried.has(rp.id) }),
                chosen: pinned === 'left' || pinned === 'right' ? pinned : undefined,
                onChoose: (side) => onOverlapSide(lp.id, side),
              }
            : undefined,
      })
    })
    // the junction at the top of the ring (in front of the first part, the one that closes the circle) is the first of the list; a row of a part made by overlap extension stays where the ring has it
    const top = junctionListOrder(plan.junctions, plan.parts[0]?.name)[0]
    const at = out.findIndex((r) => r.key === `junction-${top}`)
    if (at > 0) out.unshift(...out.splice(at, 1))
    return out
  }, [plan, binding, parts, carried, labelled, overlapPins, onOverlapSide, overlapChoosable])
  const ownBases = rows.some(({ line }) => line?.ownBases)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* a stretch named after a part is made of the construct's own bases: said once, where such a stretch is drawn (the hover note of a bar is not shown by the sequence view) */}
      {ownBases && <div style={toolMuted}>{OWN_BASES_LEGEND}</div>}
      {rows.map(({ key, viewName, title, note, line, reason, junction, pill, afterPart, segments, overlap }) => (
        <RowFrame key={key} afterPart={afterPart}>
          <RowTitle title={title} note={note} pill={pill} afterPart={afterPart} segments={segments} overlap={overlap} />
          {line ? (
            <Suspense fallback={<div style={{ ...toolMuted, height: 100 }} />}>
              <EmbeddedSequenceView
                viewName={viewName}
                sequenceData={{ name: line.name, sequence: line.sequence, circular: false as const, features: line.features }}
                enzymeNames={line.enzyme ? [line.enzyme] : []}
                height="fit"
                fitFloor={96}
                // the row of a part is a whole product: as tall as all its rows, so that only the window around it scrolls (no double scrolling)
                fitUncapped={!junction}
                charWidth={CLONING_CHAR_WIDTH}
                blankN={junction}
                strongCuts={junction}
                copyOverride={(sel) => {
                  // a clicked primer is copied 5' to 3' as it is ordered (a reverse oligo is drawn as its reverse complement); it is the oligo the bar was drawn from (two oligos may carry one name)
                  return primerAtRange(line, sel)?.sequence.toUpperCase() ?? null
                }}
                renameFeature={(bar) => {
                  // the Name field of OVE's own Edit Feature dialog is live on a primer bar; the name is the oligo's everywhere (primerNames.ts), and the oligo is the one the bar was drawn from;
                  // an oligo that the chosen list holds has the list's name, which is changed in the list
                  const oligo = renamableOligoOfBar(line, bar, (sequence) => isNamedByList(sequence, listNames))
                  return oligo ? (name) => name !== oligo.name && onRenamePrimer(oligo.sequence, name) : null
                }}
                releaseOnUnmount
              />
            </Suspense>
          ) : (
            <div style={toolMuted}>{reason}</div>
          )}
        </RowFrame>
      ))}
    </div>
  )
}
