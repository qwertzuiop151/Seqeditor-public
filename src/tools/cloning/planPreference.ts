// Which of several plans that all reproduce the construct is returned. A plan the simulation reproduces with nothing unintended
// found is final; one with simulation problems (an overlap or an overhang pairing nobody designed, a second PCR product) is kept
// only as the fallback while the planner looks for a clean one (another enzyme, another grouping).
import type { CloningPlan } from './cloningTypes'

/** The simulated circle equals the construct and the simulation found nothing unintended. */
export const isClean = (p: CloningPlan): boolean => p.verification.circleEqualsTarget && p.verification.problems.length === 0

/** The better of two plans that both reproduce the construct: fewer simulation problems, then fewer oligos. */
export function betterPlan(a: CloningPlan | null, b: CloningPlan): CloningPlan {
  if (!a) return b
  if (b.verification.problems.length !== a.verification.problems.length) return b.verification.problems.length < a.verification.problems.length ? b : a
  return b.primers.length < a.primers.length ? b : a
}
