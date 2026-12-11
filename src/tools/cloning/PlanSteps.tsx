// The body of the section "Steps" of the Custom cloning window (issue #244, variant C of four drawn variants, 08.12.2026): ONE sentence per tube and the products that go into it as a line of labels. The PCRs of the tube
// were behind a button here until 10.12.2026; they are the table of the section PCRs at the foot of the window now (PcrSection.tsx: his idea, one table with the template that is also copied for Excel), not twice. A part is told by its label (PCR 1, PCR 2 ...: the place in the list, the number of the ring and of its cards; the wish of 08.12.2026 for the overviews), its full name is the tooltip and the card of
// the part, which a click on the label picks on the ring. Information never rests on colour alone: the labels and the words carry it, the picture of the product is a ring for a circle and a bar for a linear piece. What the
// plan holds is read by `planTubeSteps.ts`; where that cannot say it for sure, the list of lines of the steps is shown as it was before, so that nothing the plan does is left out.
import { useMemo } from 'react'
import { CHROME_MUTED } from '../../ui/chromeColors'
import { toolMuted } from '../toolWindowStyles'
import type { AssemblyPart } from './assemblyParts'
import type { CloningPlan } from './cloningTypes'
import { PartLabel } from './PartLabelButton'
import { productLabelOfTube, sentenceOfTube, tubeStepsOfPlan, type TubeStep } from './planTubeSteps'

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

function Tube({ step, withTube }: { step: TubeStep; withTube: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div>{sentenceOfTube(step, withTube)}</div>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }} aria-label={`Products joined in ${step.tube}`} role="group">
        {step.inputs.map((_, i) => (
          <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {i > 0 && <span style={{ opacity: 0.55, margin: '0 3px' }}>+</span>}
            <PartLabel label={step.inputLabels[i]} title={step.inputTitles[i]} partId={step.inputPartIds[i]} />
          </span>
        ))}
        <span style={{ opacity: 0.7, margin: '0 6px' }}>&rarr;</span>
        <ProductGlyph closed={step.closed} />
        <span style={{ ...toolMuted, marginLeft: 4 }}>{productLabelOfTube(step)}</span>
      </div>
    </div>
  )
}

export default function PlanSteps({ plan, parts }: { plan: CloningPlan; parts: readonly AssemblyPart[] }) {
  const steps = useMemo(() => tubeStepsOfPlan(plan, parts.map((p) => p.id)), [plan, parts])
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
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {steps.map((s) => (
        <Tube key={s.tube} step={s} withTube={steps.length > 1} />
      ))}
      {/* the steps are on Automatic and the planner took more than one reaction: it says why, and where to change it */}
      {!!plan.twoStepsBecause?.length && (
        <div style={toolMuted}>
          One reaction with all parts was tried first and not used: {plan.twoStepsBecause.map((r) => r.replace(/^one reaction: /, '')).join('; ')}. The setting Steps can force one reaction.
        </div>
      )}
    </div>
  )
}
