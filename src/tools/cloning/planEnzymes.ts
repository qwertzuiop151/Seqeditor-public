// The restriction enzymes a plan uses: the ones whose recognition sites its primers carry and whose cuts its reactions make. The maps that are made from the plan (the product, the assembly map) open with
// exactly these ticked, so that their cut sites are shown at once (30.11.2026). One definition, asked of the plan's own records and no other source: a Gibson plan names none, and the list
// of candidates the planner considered (`plan.enzymes`) is not it (it holds enzymes the plan does not use).
import type { CloningPlan } from './cloningTypes'

/** The names of the enzymes of a plan, each once, in the order they are first met (the reactions first, then the junctions, the primers and the products of the PCRs). The label of a one-pot reaction joins its enzymes ("A + B"). */
export function enzymesOfPlan(plan: Pick<CloningPlan, 'products' | 'junctions' | 'primers' | 'amplicons'>): string[] {
  const labels = [
    ...plan.products.filter((p) => p.kind === 'typeIIS').map((p) => p.enzyme),
    ...plan.junctions.map((j) => j.enzyme),
    ...plan.primers.map((p) => p.enzyme),
    ...plan.amplicons.map((a) => a.enzyme),
  ]
  const names: string[] = []
  for (const label of labels) {
    for (const part of (label ?? '').split(' + ')) {
      const name = part.trim()
      if (name && !names.includes(name)) names.push(name)
    }
  }
  return names
}
