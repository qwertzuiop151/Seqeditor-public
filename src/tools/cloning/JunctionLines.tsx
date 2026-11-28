// The junctions of a plan, one line each, in the REAL embedded sequence view: the end of the PCR product on the left, N between,
// the end of the PCR product on the right, the enzyme of the junction ticked so its cut sites are drawn. The two ends that complement each
// other stand next to each other, and every oligo is drawn from its 5' end as far as its tail and the first bases of its annealing part reach (junctionLine.ts: not over
// its whole length, which the oligo table states), cut into what its stretches are for.
import { lazy, Suspense, useMemo, type CSSProperties } from 'react'
import { toolMuted } from '../toolWindowStyles'
import type { CloningPlan } from './cloningTypes'
import { CLONING_CHAR_WIDTH, junctionLine, primerAtRange, renamableOligoOfBar } from './junctionLine'
import { OWN_BASES_LEGEND } from './cloningViewModel'

// Lazy: the view drags the editor's store graph (and its stylesheet) into whatever imports it, and the node test environment cannot parse that.
const EmbeddedSequenceView = lazy(() => import('../../enzymes/EmbeddedSequenceView'))

const rowTitle: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 2 }

export default function JunctionLines({ plan, binding, onRenamePrimer }: { plan: CloningPlan; binding: Map<string, number>; onRenamePrimer: (sequence: string, name: string) => void }) {
  const lines = useMemo(
    () =>
      plan.junctions.map((j) => {
        const r = junctionLine(plan, j, binding)
        return { j, r, data: r.ok ? { name: r.line.name, sequence: r.line.sequence, circular: false as const, features: r.line.features } : null }
      }),
    [plan, binding],
  )
  const ownBases = lines.some(({ r }) => r.ok && r.line.ownBases)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* a stretch named after a part is made of the construct's own bases: said once, where such a stretch is drawn (the hover note of a bar is not shown by the sequence view) */}
      {ownBases && <div style={toolMuted}>{OWN_BASES_LEGEND}</div>}
      {lines.map(({ j, r, data }, i) => (
        <div key={i}>
          <div style={rowTitle}>
            <span style={{ fontWeight: 600 }}>{`${j.leftPart} | ${j.rightPart}`}</span>
            <span style={toolMuted}>{`${j.kind === 'overhang' ? `${j.sequence} overhang` : `${j.sequence.length} nt overlap`}${j.enzyme ? `, ${j.enzyme}` : ''}`}</span>
          </div>
          {data && r.ok ? (
            <Suspense fallback={<div style={{ ...toolMuted, height: 100 }} />}>
              <EmbeddedSequenceView
                viewName={`cc-junction-${i}`}
                sequenceData={data}
                enzymeNames={r.line.enzyme ? [r.line.enzyme] : []}
                height="fit"
                fitFloor={96}
                charWidth={CLONING_CHAR_WIDTH}
                blankN
                strongCuts
                copyOverride={(sel) => {
                  // a clicked primer is copied WHOLE, 5' to 3' as it is ordered, although the line draws only its 5' part; it is the oligo the bar was drawn from (two oligos may carry one name)
                  return primerAtRange(r.line, sel)?.sequence.toUpperCase() ?? null
                }}
                renameFeature={(bar) => {
                  // the Name field of OVE's own Edit Feature dialog is live on a primer bar; the name is the oligo's everywhere (primerNames.ts), and the oligo is the one the bar was drawn from
                  const oligo = renamableOligoOfBar(r.line, bar)
                  return oligo ? (name) => name !== oligo.name && onRenamePrimer(oligo.sequence, name) : null
                }}
                releaseOnUnmount
              />
            </Suspense>
          ) : (
            <div style={toolMuted}>{r.ok ? '' : r.reason}</div>
          )}
        </div>
      ))}
    </div>
  )
}
