// The body of the section "Steps" of the Custom cloning window (issue #244, variant C of four drawn variants, 08.12.2026): ONE sentence per tube, the products that go into it as a line of labels, and the PCRs of the tube
// behind a button. A part is told by its label (PCR 1, PCR 2 ...: the place in the list, the number of the ring and of its cards; the wish of 08.12.2026 for the overviews), its full name is the tooltip and the card of
// the part, which a click on the label picks on the ring. Information never rests on colour alone: the labels and the words carry it, the picture of the product is a ring for a circle and a bar for a linear piece. What the
// plan holds is read by `planTubeSteps.ts`; where that cannot say it for sure, the list of lines of the steps is shown as it was before, so that nothing the plan does is left out.
import { Fragment, useMemo, useState } from 'react'
import { CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { formatNumber } from '../../util/formatNumber'
import { toolMuted, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import type { AssemblyPart } from './assemblyParts'
import type { CloningPlan } from './cloningTypes'
import { overlapExtensionStepText } from './overlapExtension'
import PartLabelButton from './PartLabelButton'
import { requestPickPart } from './pickRequest'
import { productLabelOfTube, rowsLabelOfTube, sentenceOfTube, tubeStepsOfPlan, type StepRow, type TubeStep } from './planTubeSteps'

const tubeLabelStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: 24,
  padding: '0 8px',
  borderRadius: 12,
  border: `1px solid ${CHROME_MUTED}`,
  background: 'rgba(159,178,200,0.12)',
  fontWeight: 700,
  fontSize: 12,
  color: CHROME_TEXT,
} as const

/** A part told by its label: a click on it picks the part (its tooltip is the full name). The linear product of an earlier tube is a plain label, there is no part to pick. */
function Label({ label, title, partId }: { label: string; title?: string; partId: string | null }) {
  return partId ? (
    <PartLabelButton label={label} name={title ?? label} onPick={() => requestPickPart(partId)} />
  ) : (
    <span style={tubeLabelStyle} title={title}>
      {label}
    </span>
  )
}

/** What the reaction makes, drawn: a ring for a circle, a bar for a linear piece. */
function ProductGlyph({ closed }: { closed: boolean }) {
  return closed ? (
    <svg width={26} height={26} viewBox="0 0 26 26" aria-hidden style={{ verticalAlign: 'middle' }}>
      <circle cx={13} cy={13} r={9} fill="none" stroke={CHROME_MUTED} strokeWidth={3} />
    </svg>
  ) : (
    <svg width={34} height={26} viewBox="0 0 34 26" aria-hidden style={{ verticalAlign: 'middle' }}>
      <line x1={5} y1={13} x2={29} y2={13} stroke={CHROME_MUTED} strokeWidth={4} strokeLinecap="round" />
    </svg>
  )
}

/** The widths of the columns in px: the same in every tube, so that the columns of the tubes line up, and close together, so that the eye follows a row from the label to the size. */
const COLUMN_WIDTHS = [110, 170, 170, 110]
const COLUMN_HEADS = ['PCR', 'Forward primer', 'Reverse primer', 'Product']

function RowsTable({ step, id }: { step: TubeStep; id: string }) {
  const note = (r: StepRow): string => (r.annealed ? 'annealed oligos (no PCR)' : r.tiles.length ? overlapExtensionStepText(r.tiles) : '')
  return (
    <table id={id} style={{ ...toolTable, width: COLUMN_WIDTHS.reduce((a, b) => a + b, 0), tableLayout: 'fixed', alignSelf: 'flex-start' }} aria-label={`PCRs of ${step.tube}`}>
      <thead>
        <tr>
          {COLUMN_HEADS.map((head, i) => (
            <th key={head} style={{ ...toolTh, width: COLUMN_WIDTHS[i], textAlign: i === COLUMN_HEADS.length - 1 ? 'right' : 'left' }}>
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {step.rows.map((r, i) => (
          <Fragment key={i}>
            <tr>
              <td style={toolTd}>
                <Label label={r.label} title={r.name} partId={r.partId} />
              </td>
              <td style={{ ...toolTd, overflowWrap: 'anywhere' }}>{r.forward}</td>
              <td style={{ ...toolTd, overflowWrap: 'anywhere' }}>{r.reverse}</td>
              <td style={{ ...toolTd, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatNumber(r.length)} bp</td>
            </tr>
            {note(r) && (
              <tr>
                <td colSpan={COLUMN_HEADS.length} style={{ ...toolTd, ...toolMuted, paddingTop: 0 }}>
                  {note(r)}
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

function Tube({ step, withTube, open, onToggle }: { step: TubeStep; withTube: boolean; open: boolean; onToggle: () => void }) {
  const tableId = `steps-rows-${step.letter}`
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span>{sentenceOfTube(step, withTube)}</span>
        {step.rows.length > 0 && (
          <button type="button" className="bp3-button bp3-small" aria-expanded={open} aria-controls={tableId} onClick={onToggle}>
            {open ? 'Hide' : 'Show'} {rowsLabelOfTube(step)}
          </button>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }} aria-label={`Products joined in ${step.tube}`} role="group">
        {step.inputs.map((_, i) => (
          <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {i > 0 && <span style={{ opacity: 0.55, margin: '0 3px' }}>+</span>}
            <Label label={step.inputLabels[i]} title={step.inputTitles[i]} partId={step.inputPartIds[i]} />
          </span>
        ))}
        <span style={{ opacity: 0.7, margin: '0 6px' }}>&rarr;</span>
        <ProductGlyph closed={step.closed} />
        <span style={{ ...toolMuted, marginLeft: 4 }}>{productLabelOfTube(step)}</span>
      </div>
      {open && step.rows.length > 0 && <RowsTable step={step} id={tableId} />}
    </div>
  )
}

export default function PlanSteps({ plan, parts }: { plan: CloningPlan; parts: readonly AssemblyPart[] }) {
  const steps = useMemo(() => tubeStepsOfPlan(plan, parts.map((p) => p.id)), [plan, parts])
  const [openTubes, setOpenTubes] = useState<ReadonlySet<string>>(() => new Set())
  if (!steps) {
    // a plan this view cannot say for sure: the lines of the steps, as they were
    return (
      <ol style={{ margin: 0, paddingLeft: 18 }}>
        {plan.stages.flatMap((s) =>
          s.reactions.map((r, i) => (
            <li key={`${s.stage}-${i}`} style={{ marginBottom: 2 }}>
              <span style={toolMuted}>{r.name}: </span>
              {r.text}
            </li>
          )),
        )}
      </ol>
    )
  }
  const toggle = (tube: string) =>
    setOpenTubes((was) => {
      const next = new Set(was)
      if (!next.delete(tube)) next.add(tube)
      return next
    })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {steps.map((s) => (
        <Tube key={s.tube} step={s} withTube={steps.length > 1} open={openTubes.has(s.tube)} onToggle={() => toggle(s.tube)} />
      ))}
    </div>
  )
}
