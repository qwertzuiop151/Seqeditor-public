// Which of several plans is returned: the ONE ranking of plans, read by the planners (the best of the plans they keep as the fallback while a clean one is looked
// for: another enzyme, another grouping) and by planCloning (the best of the ways to carry the short parts). A plan the simulation reproduces with nothing unintended
// found is final; one with simulation problems (an overlap or an overhang pairing nobody designed, a second PCR product) is kept only as the fallback.
import type { CloningPlan } from './cloningTypes'

/** The simulated circle equals the construct and the simulation found nothing unintended. */
export const isClean = (p: CloningPlan): boolean => p.verification.circleEqualsTarget && p.verification.problems.length === 0

/** What ranks a plan, the most important first, a smaller number is better: not clean, a circle that differs from the construct, simulation problems, oligos. */
const rankOf = (p: CloningPlan): number[] => [isClean(p) ? 0 : 1, p.verification.circleEqualsTarget ? 0 : 1, p.verification.problems.length, p.primers.length]

/**
 * The ranking of two plans: a clean plan first, then one whose simulated circle equals the construct, then fewer simulation problems, then fewer oligos. Negative
 * where `a` ranks before `b`, positive where `b` ranks before `a`, 0 where they rank alike: what a tie means is for the caller to say (the planners keep the plan they
 * found first, which is the one of the better enzyme or grouping; planCloning takes the one with fewer oligo bases in all).
 */
export function comparePlans(a: CloningPlan, b: CloningPlan): number {
  const ra = rankOf(a)
  const rb = rankOf(b)
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i]
  return 0
}

/** The better of two plans; where they rank alike `a`, the plan found first, stays. */
export function betterPlan(a: CloningPlan | null, b: CloningPlan): CloningPlan {
  if (!a) return b
  return comparePlans(b, a) < 0 ? b : a
}
