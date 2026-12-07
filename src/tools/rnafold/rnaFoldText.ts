// The structure as text, in the form RNAfold prints it: a name line, the sequence, then the structure in dot-bracket notation (one character per base: a bracket pair is a base pair, a dot an unpaired base) followed by
// its free energy in kcal/mol in brackets. The text is what the button "Copy structure" puts on the clipboard.
import type { RnaFoldingAnalysis } from './rnaFoldAnalysis'

export type StructureKey = 'mfe' | 'centroid'

/** The words that name a structure in the window and in its text. */
export const STRUCTURE_LABEL: Record<StructureKey, string> = { mfe: 'MFE structure', centroid: 'Centroid structure' }

/** The three lines (name, sequence, structure with its energy) of one structure of an analysis. */
export function structureText(a: RnaFoldingAnalysis, which: StructureKey, name: string): string {
  const s = a[which]
  return `>${name} ${STRUCTURE_LABEL[which]}\n${a.sequence}\n${s.dotBracket} (${s.energy.toFixed(2)})`
}
