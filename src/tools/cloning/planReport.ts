// A plan as plain text, for the scripts of dev/cloning that print one (the gates and experiments); the window does not use it, it draws its own views (PlanResult.tsx). Facts only (no
// verdict on whether a reaction will work at the bench): the oligos, the junctions, the steps, and what the simulation found.
import type { CloningPlan, PlanFailure } from './cloningTypes'

const rpad = (s: string, n: number) => (s.length >= n ? s : s + ' '.repeat(n - s.length))

export function renderPlan(plan: CloningPlan | PlanFailure): string {
  if ('failed' in plan) return [`NO PLAN: ${plan.reason}`, ...plan.details.map((d) => `  - ${d}`)].join('\n')
  const lines: string[] = []
  lines.push(`${plan.chemistry === 'typeIIS' ? 'Type IIS' : plan.chemistry === 'gibson' ? 'Gibson' : 'Type IIS + Gibson'} assembly of ${plan.parts.length} parts into ${plan.target.length} bp`)
  lines.push(plan.parts.map((p) => `${p.name} (${p.length} bp)`).join(' | ') + ' | (back to the first)')
  if (plan.enzymes.length) {
    lines.push('')
    lines.push('Recognition sites per part (parts in order; the last column: in the whole construct)')
    for (const e of plan.enzymes) lines.push(`  ${rpad(e.enzyme, 7)} ${e.sitesPerPart.join(' ')}  | ${e.sitesInConstruct}${e.cleanEverywhere ? '  (free in the construct)' : ''}`)
  }
  lines.push('')
  lines.push('Junctions')
  for (const j of plan.junctions) lines.push(`  ${rpad(j.leftPart + ' | ' + j.rightPart, 40)} ${j.kind === 'overhang' ? 'overhang' : 'overlap'} ${j.sequence}  ${j.enzyme ?? ''} G/C ${j.gc}  (${j.where})`)
  lines.push('')
  lines.push('Oligos (5′ to 3′; tail | annealing part)')
  for (const p of plan.primers) {
    lines.push(`  ${rpad(p.name, 9)} ${rpad(String(p.sequence.length) + ' nt', 7)} ${p.tail ? p.tail + ' | ' : ''}${p.annealing}   [${p.purpose}; anneal G/C ${p.annealingGc}, last 5: ${p.clampGc}, Tm ${p.tm === null ? '-' : p.tm.toFixed(1)}]`)
  }
  lines.push('')
  lines.push('Steps')
  for (const s of plan.stages) for (const r of s.reactions) lines.push(`  ${s.stage}. ${r.name}: ${r.text}`)
  lines.push('')
  lines.push('PCR products: ' + plan.amplicons.filter((a) => !a.made).map((a) => `${a.name} ${a.length} bp`).join(', '))
  const duplexes = plan.amplicons.filter((a) => a.made)
  if (duplexes.length) lines.push('Annealed oligos: ' + duplexes.map((a) => `${a.name} ${a.length} bp`).join(', '))
  lines.push('')
  lines.push(
    `Simulation: ${plan.verification.circleEqualsTarget ? `the finished molecule is the construct (${plan.verification.productLength} bp)` : 'the finished molecule is NOT the construct'}; sites left in the product: ${
      Object.entries(plan.verification.sitesInProduct).map(([k, v]) => `${k} ${v}`).join(', ') || 'none counted'
    }`,
  )
  for (const p of plan.verification.problems) lines.push(`  ! ${p}`)
  for (const w of plan.warnings) lines.push(`  note: ${w}`)
  return lines.join('\n')
}
