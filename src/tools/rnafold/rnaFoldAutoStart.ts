// When the RNA folding window folds by itself, and what it says while it does. The window has no button that starts a fold: it folds when it opens, and again whenever what is folded or how it is folded changes (the region, the
// bases of the construct in it, the molecule, lonely pairs, the temperature). A choice made with a button starts the fold at once; a number is typed digit by digit, so a fold waits until the typing has stopped, and a fold that
// is running is replaced by the next. Pure, so the rules are tested without the window.
import { estimateFoldSeconds } from './foldLimits'

/** How long the window waits after the last change of a typed field (a region number, the temperature, a base of the construct in the region) before it folds. */
export const SETTLE_MS = 450

/** A calculation that takes longer than this shows its progress; a faster one never flashes a progress bar. */
export const PROGRESS_AFTER_MS = 200

/** What one fold was asked for, in two parts: what is typed (the temperature and the bases of the region) and what is chosen with buttons (the molecule and lonely pairs). */
export interface JobKey {
  typed: string
  choice: string
}

export function jobKeyOf(o: { molecule: string; lonelyPairs: string; temperature: number; bases: string }): JobKey {
  return { typed: `${o.temperature}|${o.bases}`, choice: `${o.molecule}|${o.lonelyPairs}` }
}

export const sameJob = (a: JobKey | null, b: JobKey): boolean => !!a && a.typed === b.typed && a.choice === b.choice

export interface AutoFoldPlan {
  /** Whether a fold is to be started for the key now asked for. */
  fold: boolean
  /** The wait before it starts: none for the first fold of the window and where only a button choice changed, SETTLE_MS where something typed changed. */
  delayMs: number
}

/**
 * `last` is the key of the fold started last (null before the first), `now` the key asked for, `allowed` whether the region may be folded at all (length limit, start before end), `opening` whether this is the
 * window opening (the first look at the settings). A window that opened on a region that could not be folded folds the first region that can, after the typing has stopped.
 */
export function autoFoldPlan(last: JobKey | null, now: JobKey, allowed: boolean, opening = false): AutoFoldPlan {
  if (!allowed || sameJob(last, now)) return { fold: false, delayMs: 0 }
  if (opening) return { fold: true, delayMs: 0 }
  if (last === null) return { fold: true, delayMs: SETTLE_MS }
  return { fold: true, delayMs: last.typed === now.typed ? 0 : SETTLE_MS }
}

export interface ProgressWords {
  /** Percent done, 0 to 100. */
  pct: number
  /** The step that is running: the minimum free energy takes about the first third of the time, the partition function the rest. */
  step: 'minimum free energy' | 'partition function'
  /** Seconds since the start. */
  elapsedS: number
  /** The estimate of the whole calculation in seconds, rounded; null where it is short (a few seconds) and an estimate would only be noise. */
  estimateS: number | null
}

export function progressOf(fraction: number, startedAt: number, now: number, length: number, noLonelyPairs: boolean): ProgressWords {
  const estimate = estimateFoldSeconds(length, noLonelyPairs)
  return {
    pct: Math.max(0, Math.min(100, Math.round((Number.isFinite(fraction) ? fraction : 0) * 100))),
    step: fraction < 0.3 ? 'minimum free energy' : 'partition function',
    elapsedS: Math.max(0, Math.round((now - startedAt) / 1000)),
    estimateS: estimate >= 3 ? Math.round(estimate) : null,
  }
}
