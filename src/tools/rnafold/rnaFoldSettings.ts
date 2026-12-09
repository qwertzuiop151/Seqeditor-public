// The settings of one fold in the RNA folding window and what is read off them without the window: the molecule, the treatment of isolated base pairs, the temperature, the region as it was asked for, whether a result
// on show still answers the settings in the row, and the frequency of the minimum free energy structure as a percentage. Pure, so the rules are tested without the editor's store.

export type FoldMoleculeChoice = 'rna' | 'dna'
export type LonelyPairs = 'excluded' | 'allowed'

/** What a fold was asked for: compared with the settings in the row to see whether the result on show still answers them. */
export interface FoldSettings {
  from: number
  to: number
  molecule: FoldMoleculeChoice
  lonelyPairs: LonelyPairs
  temperature: number
}

/**
 * What a new window starts with for isolated base pairs: allowed (his decision of 08.12.2026; RNAfold's own default). The form of the RNAfold web server starts with them excluded (`--noLP`), which is what
 * the window did before; the choice in the row gives that structure with one click.
 */
export const DEFAULT_LONELY_PAIRS: LonelyPairs = 'allowed'

/** The option of the fold (`noLonelyPairs`, ViennaRNA's `--noLP`) that a choice in the row stands for. */
export const noLonelyPairsOf = (choice: LonelyPairs): boolean => choice === 'excluded'

/** The temperature a new window starts with, and the range the field offers (the calculation itself is right from -10 to 110 C, rnaFoldAnalysis.ts). */
export const DEFAULT_TEMPERATURE = 37
export const MIN_TEMPERATURE = 0
export const MAX_TEMPERATURE = 100

export const sameSettings = (a: FoldSettings, b: FoldSettings): boolean =>
  a.from === b.from && a.to === b.to && a.molecule === b.molecule && a.lonelyPairs === b.lonelyPairs && a.temperature === b.temperature

/** The frequency of the minimum free energy structure as a percentage: two decimals, "< 0.01" where it is smaller. */
export function percentText(fraction: number): string {
  const p = fraction * 100
  return p > 0 && p < 0.005 ? '< 0.01' : p.toFixed(2)
}
