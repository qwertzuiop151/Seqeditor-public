// Free energy of a GIVEN secondary structure under ViennaRNA's default energy model (RNAeval, -d2): the sum of the energies of the loops
// of the structure, with the same loop energy functions the folding calculations use (../structure/viennaRnaLoopEnergies.ts), at the temperature
// of the options (default 37 C; ViennaRNA's eval_structure at md.temperature: the integer MFE parameters of that temperature).
import { RTYPE, paramsFor, eHairpin, eInterior, eExterior, eMultiStem } from '../structure/viennaRnaLoopEnergies'
import { dotBracketToPairTable, prepareSequence, type FoldOptions } from './foldInput'

export interface StructureEnergy {
  /** Free energy in kcal/mol. */
  energy: number
  /** Free energy in dcal/mol (an integer). */
  energyDcal: number
}

/**
 * Energy of a structure (pair table or dot-bracket string, no crossing pairs). Throws when a pair cannot form (not A-U, G-C or G-U) or closes a
 * hairpin loop of fewer than 3 bases. Lonely pairs are allowed here whatever the options say: the energy of a structure does not depend on
 * how it was found.
 */
export function evaluateStructure(sequence: string, structure: string | ArrayLike<number>, options: FoldOptions = {}): StructureEnergy {
  const P = paramsFor(options.molecule ?? 'rna', options.temperature)
  const seq = prepareSequence(sequence, { molecule: options.molecule })
  const { n, S, text } = seq
  const partner = typeof structure === 'string' ? dotBracketToPairTable(structure) : structure
  if (partner.length !== n) throw new Error(`The structure has ${partner.length} positions, the sequence ${n}.`)
  let total = 0
  for (let i = 0; i < n; i++) {
    const j = partner[i]
    if (j <= i) continue
    const type = seq.pairType(i, j)
    if (!type) throw new Error(`The pair ${i + 1}-${j + 1} (${text[i]}-${text[j]}) cannot form.`)
    if (j - i - 1 < 3) throw new Error(`The pair ${i + 1}-${j + 1} closes a hairpin loop of fewer than 3 bases.`)
    // exterior stems: the pair is not enclosed by another pair
    // (collected below from the scan of the exterior loop)
    // loop closed by (i, j)
    let branches = 0
    let unpaired = 0
    let firstP = -1
    let firstQ = -1
    let stems = 0
    for (let k = i + 1; k < j; ) {
      if (partner[k] > k) {
        if (branches === 0) {
          firstP = k
          firstQ = partner[k]
        }
        branches++
        stems += eMultiStem(P, seq.pairType(k, partner[k]), S[k - 1], S[partner[k] + 1])
        k = partner[k] + 1
      } else {
        unpaired++
        k++
      }
    }
    if (branches === 0) total += eHairpin(P, j - i - 1, type, S[i + 1], S[j - 1], text, i)
    else if (branches === 1) {
      total += eInterior(P, firstP - i - 1, j - firstQ - 1, type, RTYPE[seq.pairType(firstP, firstQ)], S[i + 1], S[j - 1], S[firstP - 1], S[firstQ + 1])
    } else total += P.MLclosing + eMultiStem(P, RTYPE[type], S[j - 1], S[i + 1]) + stems + unpaired * P.MLbase
  }
  // exterior loop
  for (let k = 0; k < n; ) {
    if (partner[k] > k) {
      const j = partner[k]
      total += eExterior(P, seq.pairType(k, j), k > 0 ? S[k - 1] : -1, j < n - 1 ? S[j + 1] : -1)
      k = j + 1
    } else k++
  }
  return { energy: total / 100, energyDcal: total }
}
