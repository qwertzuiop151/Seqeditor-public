// Short parts of the Custom cloning planner: a part that no PCR makes (it has no annealing part at its ends, or no template) is made another way. Three ways exist:
//   - carried half on each neighbour: a part of 71 up to 2 x 70 bp rides on the 5' tails of the primers of BOTH its neighbours (carryParts.ts; the planner does it by itself, there is no choice);
//   - overlap extension: tiles assemble the part, the outer primers amplify it (overlapExtension.ts);
//   - annealed oligos: a duplex that presents the overhangs its two neighbours need (annealedDuplex.ts; Type IIS only).
// This file is the ONE answer to "which way applies to a part of this length in this method" (the parts list offers by it, planCloning refuses by it, the failure message takes its button from it),
// the words of the ways, the cut points of a carried part, and the NAMED RULES of the lab that every one of the ways keeps, each with its source and the setting that holds its number.
import type { Chemistry } from './planCloning'
import type { CloningRules, MadeBy } from './cloningTypes'

/** Whether a way applies: yes, or why not (a sentence for the user). */
export type Applies = { ok: true } | { ok: false; reason: string }

export interface WaysToMake {
  annealed: Applies
  overlap: Applies
}

/** The last bases of an oligo that the clamp rule reads (the last five nt at the 3' end carry at least `clampGc` G/C): one number for primers, tiles and duplex oligos. */
export const CLAMP_WINDOW = 5

/** The words of the ways, as the parts list and the messages say them (one definition). */
export const MADE_BY_WORDS = { pcr: 'PCR', annealed: 'Annealed oligos', overlap: 'Overlap extension' } as const

/** How a way is said after "make the part": "from annealed oligos", "by overlap extension" (the button of the failure note and the refusal use the same words). */
export const MADE_BY_PHRASE = { annealed: 'from annealed oligos', overlap: 'by overlap extension' } as const

/** Why a duplex is not planned with another method than Type IIS (said wherever such a part is refused). */
export const ANNEALED_TYPE_IIS_ONLY = 'only the Type IIS method plans it: the duplex presents the sticky ends that a Type IIS digest of its neighbours leaves, and a Gibson join has no sticky ends'

/**
 * The shortest part overlap extension can make: the outer forward primer, one tile, a second tile and the outer reverse primer in a row, the two outer primers each at least as long as the shortest
 * annealing part, every window one overlap long (60 bp at the defaults).
 */
export const minOverlapExtensionLength = (rules: CloningRules): number => 2 * Math.max(rules.minAnnealLen, rules.tileOverlap) + rules.tileOverlap

/**
 * The longest part a duplex is offered for: the double-stranded core and the two overhang windows lie within the reach of the junctions, so a part is a little longer than its core (the design gives
 * the exact number, and a blocker with it where the oligos would be too long).
 */
export const maxDuplexPart = (rules: CloningRules): number => rules.maxDuplexCore + 2 * rules.overhangReach

/** Which of the two ways to make a part that is no PCR applies to a part of `length` bp in this method. The default (PCR) always applies and is not listed. */
export function waysToMake(length: number, chemistry: Chemistry, rules: CloningRules): WaysToMake {
  const annealed: Applies =
    chemistry !== 'typeIIS'
      ? { ok: false, reason: ANNEALED_TYPE_IIS_ONLY }
      : length < rules.minAnnealLen
        ? { ok: false, reason: `a part of ${length} bp is shorter than the ${rules.minAnnealLen} nt that the two oligos of a duplex pair` }
        : length > maxDuplexPart(rules)
          ? { ok: false, reason: `a part of ${length} bp is longer than the ${maxDuplexPart(rules)} bp that two oligos of at most ${rules.maxPrimerLen} nt make (the double-stranded core is at most ${rules.maxDuplexCore} bp)` }
          : { ok: true }
  const overlap: Applies =
    length < minOverlapExtensionLength(rules)
      ? { ok: false, reason: `a part of ${length} bp is shorter than the ${minOverlapExtensionLength(rules)} bp that two outer primers and two tiles need` }
      : length > rules.maxOverlapExtensionPart
        ? { ok: false, reason: `a part of ${length} bp is longer than the ${rules.maxOverlapExtensionPart} bp that overlap extension makes (by ${length - rules.maxOverlapExtensionPart} bp)` }
        : { ok: true }
  return { annealed, overlap }
}

/** The way to make a part that a plan that stops at it offers first: the duplex where it applies (two oligos), else overlap extension, else none. */
export function waysToOffer(length: number, chemistry: Chemistry, rules: CloningRules): MadeBy | null {
  const ways = waysToMake(length, chemistry, rules)
  return ways.annealed.ok ? 'annealed' : ways.overlap.ok ? 'overlap' : null
}

/** The words of the button that makes a part this way (the failure note offers it). */
export const fixLabel = (madeBy: MadeBy, partName: string): string => `Make ${partName} ${MADE_BY_PHRASE[madeBy]}`

/**
 * The points where a part of `length` bp is cut to be carried half on each neighbour: the first piece (the bases before the point) rides on the left neighbour, the second on the right one, each at
 * most `maxCarried` bases. Ordered by their distance from the middle (the two primers then carry the same load), thinned to a grid of 5 around the middle where the range is wide: the junction
 * is made AT the cut (a Gibson overlap, a Type IIS window), and a few bases further may find the unique, G/C-rich stretch that this place does not have. Empty where no cut keeps both pieces
 * within the limit (the part is longer than two sides carry).
 */
export function splitPoints(length: number, rules: CloningRules): number[] {
  const hi = Math.min(rules.maxCarried, length - 1)
  const lo = Math.max(1, length - rules.maxCarried)
  if (lo > hi) return []
  const mid = Math.floor(length / 2)
  const inRange = (p: number) => p >= lo && p <= hi
  if (hi - lo <= 8) return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b)
  const grid: number[] = []
  for (let d = 0; d <= 20; d += 5) for (const p of d === 0 ? [mid] : [mid - d, mid + d]) if (inRange(p) && !grid.includes(p)) grid.push(p)
  return grid
}

/** One rule of the lab that the short-part ways keep: what it says, where it comes from, and the settings that hold its numbers. */
export interface ShortPartRule {
  id: 'oligo-length' | 'clamp' | 'one-direction-per-sequence' | 'no-tm' | 'short-overlaps' | 'part-never-shortened'
  rule: string
  /** Where the rule comes from (the lab's notes, stated after a design failed). */
  source: string
  /** The `CloningRules` fields that carry its numbers (none where the rule has none). */
  settings: (keyof CloningRules)[]
}

/**
 * The rules the three ways keep, named, each with its source (the lab's in-silico cloning notes, 2026-09 to 2026-11, each stated after a design was rejected). The numbers are settings; a test of
 * every rule fails without it (theWaysToMakeAPartAreOneDefinitionAndTheirLimitsAreSettings.test.ts).
 */
export const SHORT_PART_RULES: readonly ShortPartRule[] = [
  { id: 'oligo-length', rule: 'An oligo is 120 nt at most and preferably shorter than 100 nt.', source: 'the limit of the lab\'s oligo synthesis; the preference stated after a 118 nt oligo was rejected (design notes, 2026-09)', settings: ['maxPrimerLen', 'preferredOligoLen'] },
  { id: 'clamp', rule: 'The last five nt at the 3\' end of an oligo carry at least 3 G/C, for every oligo of every way.', source: 'the lab\'s primer rules (design notes, 2026-09), applied to tiles and duplex oligos as to primers', settings: ['clampGc'] },
  { id: 'one-direction-per-sequence', rule: 'Two oligos never point the same way over the same sequence.', source: 'redundant oligos in a tiling were rejected (design notes, 2026-09)', settings: [] },
  { id: 'no-tm', rule: 'A melting temperature is no reason for a design decision, with ONE exception: where the G/C rules (G/C of the annealing part, of a Gibson overlap) cannot be met because the DNA is A/T-rich, the part grows until it melts as high as the standard one (20 nt with 10 G/C), instead of being refused. The Tm column of the oligo list stays, and stays empty for an oligo that is no primer.', source: 'the lab does not design by Tm (design notes, 2026-09); the exception stated 2026-12-10: A/T-rich DNA is met with a longer overlap of the same melting temperature, not with a refusal', settings: [] },
  { id: 'short-overlaps', rule: 'Overlaps are short: a tile overlaps its neighbour by one unique window of 20 nt; a Gibson join is the shortest unique stretch of at least 20 nt with at least 10 G/C (26 nt in the designs the rule comes from), and where A/T-rich DNA has none, the shortest unique stretch that melts as high as such an overlap (up to the longest overlap tried).', source: 'an overlap of 36 nt was rejected as too long; a 20 nt overlap with 6 G/C was rejected as too weak (design notes, 2026-09 and 2026-11)', settings: ['tileOverlap', 'minOverlapLen', 'minOverlapGc'] },
  { id: 'part-never-shortened', rule: 'A functional part is never shortened to obtain an overhang: whatever the overhang window does not cover is carried by a neighbour\'s primer.', source: 'a design that cut a handle short was rejected (design notes, 2026-09)', settings: [] },
]
