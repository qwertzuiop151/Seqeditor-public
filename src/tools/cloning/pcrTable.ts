// The table of the PCRs of a plan (his idea of 10.12.2026: "forward primer, reverse primer, template, product size: the whole PCR in one table, copied to the clipboard with one click to paste into one's own Excel template; and take the PCR details out
// of the steps and put them in the section PCRs, so that nothing is said twice"). PURE: one row per PCR of the plan (`plan.amplicons`, in their order), told by its label (PCR 1, PCR 2 ...: the place of the part in the list, the number of the ring; the full
// name is the tooltip and the card of the part), with its two oligos, what it runs on, the size of its product and, for a part made by overlap extension, the line that says how. The same rows are drawn (PcrSection.tsx) and copied (`pcrCopyText`); the label,
// the part a click on it picks and the tiles are read where the steps read them (`planTubeSteps.ts`), not a second time (#57).
import { primersOfAmplicon } from './ampliconPrimers'
import type { AssemblyPart } from './assemblyParts'
import type { CloningPlan } from './cloningTypes'
import { templateLabel } from './cloningViewModel'
import { overlapExtensionStepText } from './overlapExtension'
import { tileNamesOf, tubeStepsOfPlan, type StepRow } from './planTubeSteps'

export interface PcrRow {
  /** The place of the PCR in `plan.amplicons`: the PCR check and the copy ask for the plan's amplicon by it. */
  index: number
  /** What an overview calls it: "PCR 3" (the place of the part in the list), "Part 3" where no PCR makes it, "Tube A" where the PCR runs on the linear product of an earlier tube; the name of the molecule where the plan cannot be read as tubes (`told` false). */
  label: string
  /** The label is an overview label with the part behind it (tooltip, click). False where the plan cannot be read as tubes and the name of the molecule is all there is. */
  told: boolean
  /** The name of the molecule as the plan calls it: the tooltip of the label, and the second column of the copy. */
  name: string
  /** The part a click on the label picks on the ring; null for a tube. */
  partId: string | null
  forward: string
  reverse: string
  /** What the PCR runs on, in words: the source construct of the part with its range, "the part itself", "annealed oligos (no PCR)", "assembled from N oligos", "product of Tube A". */
  template: string
  /** The size of the product (bp). */
  length: number
  /** A PCR check is possible: the duplex of annealed oligos is no PCR, there is nothing to check in the PCR window. */
  checkable: boolean
  /** One line under the row: how a part made by overlap extension is run (the words of the protocol), or ''. */
  note: string
}

/** The rows of the table of the PCRs. `parts` are the parts of the list, in the order the ring numbers them. */
export function pcrRowsOfPlan(plan: CloningPlan, parts: readonly AssemblyPart[]): PcrRow[] {
  const steps = tubeStepsOfPlan(plan, parts.map((p) => p.id))
  // the label and the click of a PCR are those of its row in the steps of its tube
  const stepRowOf = new Map<CloningPlan['amplicons'][number], StepRow>()
  for (const step of steps ?? []) plan.amplicons.filter((a) => a.tube === step.tube).forEach((a, i) => stepRowOf.set(a, step.rows[i]))
  return plan.amplicons.map((a, index) => {
    const row = stepRowOf.get(a)
    const tiles = row ? row.tiles : tileNamesOf(plan, a.moleculeId)
    const template = templateLabel(plan, parts as AssemblyPart[], a)
    return {
      index,
      label: row?.label ?? a.name,
      told: !!row,
      name: a.name,
      partId: row?.partId ?? null,
      forward: a.primers[0],
      reverse: a.primers[1],
      template: a.made === 'annealed' ? `${template} (no PCR)` : template,
      length: a.length,
      checkable: !a.made,
      note: tiles.length ? overlapExtensionStepText(tiles) : '',
    }
  })
}

/**
 * The table as it goes to the clipboard for Excel: one line per PCR, the cells separated by a tab, no header line (it is pasted into a template that has its own, like the oligos of "Copy"): the label, the name of the product (the label alone says
 * nothing in a sheet, which has no tooltip), the forward and the reverse oligo, the template, the size in bp as a plain number. The oligos carry the names they get in the oligo tables (`outsideNames` is aligned with `plan.primers`, as `oligosOfPlan` gives
 * it), so that the sheet and the oligo list say the same. A tab or a line break in a cell would break the line: it is a space.
 */
export function pcrCopyText(plan: CloningPlan, rows: readonly PcrRow[], outsideNames: readonly { name: string }[]): string {
  const cell = (s: string): string => s.replace(/[\t\r\n]+/g, ' ').trim()
  return rows
    .map((r) => {
      const ends = primersOfAmplicon(plan, plan.amplicons[r.index])
      const outside = (p: (typeof ends)['forward'], plain: string): string => (p ? (outsideNames[plan.primers.indexOf(p)]?.name ?? plain) : plain)
      return [r.label, r.name, outside(ends.forward, r.forward), outside(ends.reverse, r.reverse), r.template, String(r.length)].map(cell).join('\t')
    })
    .join('\n')
}
