// The junctions of a plan, one line each, in the REAL embedded sequence view: the end of the PCR product on the left, N between,
// the end of the PCR product on the right, the enzyme of the junction ticked so its cut sites are drawn. The two ends that complement each
// other stand next to each other, and every oligo is drawn from its 5' end as far as its tail and the first bases of its annealing part reach (junctionLine.ts: not over
// its whole length, which the oligo table states), cut into what its stretches are for.
// A part made by overlap extension has a row of its own in the same area, in the order of the ring: the junction into the part, the part (its PCR product with the outer primers, the tiles on their strands and the
// overlaps they share, overlapExtensionLine.ts), the junction out of it (30.11.2026: the part has a row of its own, as every pair of overlapping primers has one).
import { lazy, Suspense, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { JUNCTION_PILL } from '../../ui/ringDrawing'
import { revealClearOfPinnedBars } from '../revealClearOfPinnedBars'
import { toolMuted } from '../toolWindowStyles'
import type { CloningPlan } from './cloningTypes'
import { CLONING_CHAR_WIDTH, junctionLine, primerAtRange, renamableOligoOfBar, type JunctionLine } from './junctionLine'
import { overlapExtensionLine } from './overlapExtensionLine'
import type { PartAnnotation } from './partAnnotations'
import { junctionListOrder, OWN_BASES_LEGEND } from './cloningViewModel'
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
export function RowTitle({ title, note, pill, afterPart }: { title: string; note: string; pill: string | null; afterPart: number | undefined }) {
  const active = useIsShownJunction(afterPart)
  return (
    <div style={rowTitle}>
      {pill && (
        <span data-junction-plan-pill={afterPart} style={pillStyle(active)}>
          {pill}
        </span>
      )}
      <span style={{ fontWeight: 600 }}>{title}</span>
      <span style={toolMuted}>{note}</span>
    </div>
  )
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
}

export default function JunctionLines({
  plan,
  binding,
  listNames,
  onRenamePrimer,
  parts = [],
}: {
  plan: CloningPlan
  binding: Map<string, number>
  /** The names the chosen list gives the oligos it holds, by bases (primerNames.ts listNamesByBases): such an oligo is not renamed here. */
  listNames: ReadonlyMap<string, string>
  onRenamePrimer: (sequence: string, name: string) => void
  /** The parts of the list with the annotations of their sources: the row of a part made by overlap extension carries them as the assembly map does. */
  parts?: readonly { id: string; annotations?: PartAnnotation[] }[]
}) {
  const rows = useMemo(() => {
    const out: Row[] = []
    plan.junctions.forEach((j, i) => {
      // along the ring: the junction into a part, the part, the junction out of it. A junction follows a part, so the row of a part made by overlap extension stands in front of the junction that follows it
      const part = plan.parts.find((p) => p.index === j.index)
      const made = part && plan.made?.find((m) => m.mode === 'overlap' && m.id === part.id)
      const oe = made ? overlapExtensionLine(plan, made, parts) : null
      if (made && oe) {
        out.push({ key: `oe-${made.id}`, viewName: `cc-overlap-extension-${made.id.replace(/[^\w-]/g, '_')}`, title: made.name, note: `overlap extension, assembled from ${made.oligos.length} oligos, ${oe.sequence.length} bp`, line: oe, reason: '', junction: false, pill: null })
      }
      const r = junctionLine(plan, j, binding)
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
      })
    })
    // the junction at the top of the ring (in front of the first part, the one that closes the circle) is the first of the list; a row of a part made by overlap extension stays where the ring has it
    const top = junctionListOrder(plan.junctions, plan.parts[0]?.name)[0]
    const at = out.findIndex((r) => r.key === `junction-${top}`)
    if (at > 0) out.unshift(...out.splice(at, 1))
    return out
  }, [plan, binding, parts])
  const ownBases = rows.some(({ line }) => line?.ownBases)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* a stretch named after a part is made of the construct's own bases: said once, where such a stretch is drawn (the hover note of a bar is not shown by the sequence view) */}
      {ownBases && <div style={toolMuted}>{OWN_BASES_LEGEND}</div>}
      {rows.map(({ key, viewName, title, note, line, reason, junction, pill, afterPart }) => (
        <RowFrame key={key} afterPart={afterPart}>
          <RowTitle title={title} note={note} pill={pill} afterPart={afterPart} />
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
                  // a clicked primer is copied WHOLE, 5' to 3' as it is ordered, although a junction row draws only its 5' part; it is the oligo the bar was drawn from (two oligos may carry one name)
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
