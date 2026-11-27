// The molecule every PCR of a plan runs on: a part (or the source plasmid it sits in) for the first reaction, the product of an
// earlier reaction for a later one. The window needs them to hand a PCR to the PCR check; the dev oracle export needs them to re-run
// every PCR with an independent implementation.
import { partTemplates } from './planTubes'
import { prepareParts } from './prepareParts'
import type { CloningPart, CloningPlan } from './cloningTypes'

export interface PlanTemplate {
  seq: string
  circular: boolean
}

/** Molecule id (a part's id, or the id of an earlier reaction's product) to the template a PCR on it reads. Empty when the parts are invalid. */
export function planTemplates(plan: CloningPlan, parts: CloningPart[]): Map<string, PlanTemplate> {
  const prepared = prepareParts(parts)
  if ('failed' in prepared) return new Map()
  const templates = partTemplates(prepared)
  for (const prod of plan.products) if (prod.outputId) templates.set(prod.outputId, { seq: prod.sequence, circular: false })
  return templates
}
