// The two oligos of one PCR of a plan, told apart by the product itself. A PCR names its oligos (`amplicon.primers` = the forward and the reverse name), and the names are the
// user's: two oligos may carry one name (the window marks both, "Two of these oligos have this name", and refuses to add them to a table), and a lookup by name alone then returned
// the first of them for both ends. The forward oligo of a PCR is the one its product starts with, the reverse oligo the one its product ends with (as the reverse complement), so
// among the oligos of that name the product says which one is meant. Whoever reads the oligos of a PCR (the junction lines, the assembly map, the Tm gap, the binding length, the
// PCR check) takes them from here.
import { revComp } from '../../util/dna'
import type { CloningPlan, DesignedPrimer } from './cloningTypes'

export interface AmpliconPrimers {
  forward?: DesignedPrimer
  reverse?: DesignedPrimer
}

export function primersOfAmplicon(plan: CloningPlan, a: CloningPlan['amplicons'][number]): AmpliconPrimers {
  const product = a.sequence.toUpperCase()
  const pick = (name: string, fits: (p: DesignedPrimer) => boolean): DesignedPrimer | undefined => {
    const named = plan.primers.filter((p) => p.name === name)
    return named.length > 1 ? (named.find(fits) ?? named[0]) : named[0]
  }
  return {
    forward: pick(a.primers[0], (p) => p.direction === 'forward' && product.startsWith(p.sequence.toUpperCase())),
    reverse: pick(a.primers[1], (p) => p.direction === 'reverse' && product.endsWith(revComp(p.sequence.toUpperCase()))),
  }
}
