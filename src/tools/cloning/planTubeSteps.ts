// The section "Steps" of a plan, as the compact view reads it (issue #244, variant C of four drawn variants, 08.12.2026): ONE sentence per reaction tube, the parts that go into it as numbered chips, and the PCRs of
// the tube behind a button. The section was one line of text per tube with every part named in full, twice (planTubes.ts describeTubes): 678 characters in two lines for five parts, more text than is read.
//
// This is PURE, and reads only what the plan holds in structure: the products of the reactions (`plan.products`: the tube, the method, whether it closes into a circle, the sequence and the molecules that went in), the
// amplicons (`plan.amplicons`: what each PCR makes and with which two oligos) and the parts of the plan (`plan.parts`), so no text of the steps is parsed. Where the plan is not one this model can say for sure (a tube
// without a product, a line of the steps that is none of the three kinds the planners write, a molecule that is no input it can find), `tubeStepsOfPlan` answers null and the window shows the list of lines as before:
// nothing the plan does is left out of the steps.
import { formatNumber } from '../../util/formatNumber'
import type { CloningPlan } from './cloningTypes'
import { partLabel } from './partLabels'

/** One PCR (or one annealed duplex, which is no PCR) of a tube. */
export interface StepRow {
  /** The number of the part in the list, as the ring and the cards show it; "2+3" where a short part rides on the primer of the part ("RBS + GFP"); the letter of the tube that made the piece where the PCR runs on the linear product of an earlier tube. */
  chip: string
  /** The chip is the letter of a tube. */
  isTube: boolean
  /** What an overview calls it: "PCR 3" (the place in the list), "Part 3" where no PCR makes it (annealed oligos), "Tube A" for the linear product of an earlier tube. */
  label: string
  /** The part a click on the label picks on the ring; null for a tube. */
  partId: string | null
  /** The name of the molecule as the plan calls it. */
  name: string
  forward: string
  reverse: string
  length: number
  /** Made from annealed oligos: no PCR, the two oligos are its top and its bottom strand. */
  annealed: boolean
  /** The tiles of an overlap-extension part, which go into its PCR beside its two outer primers. */
  tiles: string[]
}

/** One reaction tube. */
export interface TubeStep {
  /** "Tube A". */
  tube: string
  /** "A". */
  letter: string
  rows: StepRow[]
  /** The rows that are PCRs, and the rows that are annealed duplexes. */
  pcrs: number
  annealed: number
  /** "Gibson", or the enzymes of the tube ("BsaI", "BsaI + SapI"). */
  method: string
  kind: 'gibson' | 'typeIIS'
  /** The product closes into a circle (the last tube) or is a linear piece that a later tube works on. */
  closed: boolean
  /** The length of the product the simulation made. */
  length: number
  /** What goes into the reaction, in order: the number of a part ("3", "2+3") or the letter of the tube that made the piece ("A"). */
  inputs: string[]
  /** Which of the inputs are the product of an earlier tube. */
  inputIsTube: boolean[]
  /** The tooltip of each input: the name of the part, or the tube whose product it is. */
  inputTitles: string[]
  /** The label of each input (see StepRow.label) and the part its click picks. */
  inputLabels: string[]
  inputPartIds: (string | null)[]
}

const TUBE_LINE = /^(Tube [A-Z]+): /
const ANNEALED_LINE = /: annealed oligos$/

/**
 * The steps of the plan as tubes, or null where the plan has a shape this model does not know. `listIds` are the ids of the parts of the list in the order the ring and the cards number them.
 */
export function tubeStepsOfPlan(plan: CloningPlan, listIds: readonly string[]): TubeStep[] | null {
  if (!plan.products.length) return null
  // every line of the steps must be one of the three kinds the planners write: the PCR line of a tube, the reaction of a tube, an annealed duplex
  const tubesNamed = new Set<string>()
  for (const stage of plan.stages) {
    for (const r of stage.reactions) {
      const named = TUBE_LINE.exec(r.name)
      if (named) tubesNamed.add(named[1])
      else if (!ANNEALED_LINE.test(r.name)) return null
    }
  }
  const productTubes = new Set(plan.products.map((p) => p.tube))
  if (tubesNamed.size !== productTubes.size || [...tubesNamed].some((t) => !productTubes.has(t))) return null

  const numberOf = (partId: string): number | null => {
    const i = listIds.indexOf(partId)
    return i < 0 ? null : i + 1
  }
  const spanById = new Map(plan.parts.map((s) => [s.id, s]))
  const letterOf = (tube: string): string => /^Tube ([A-Z]+)$/.exec(tube)?.[1] ?? tube
  /** "3", or "2+3" for a molecule that carries a short part: the numbers of its members, in order; the letter of the tube for a molecule that is the linear product of an earlier tube (a PCR of the second step runs on it). */
  const chipOf = (moleculeId: string, before: number, annealed: boolean): { chip: string; isTube: boolean; label: string; partId: string | null } | null => {
    const maker = plan.products.slice(0, before).find((p) => p.outputId === moleculeId)
    if (maker) return { chip: letterOf(maker.tube), isTube: true, label: `Tube ${letterOf(maker.tube)}`, partId: null }
    const members: { id: string; carried?: boolean }[] = spanById.get(moleculeId)?.members ?? [{ id: moleculeId }]
    const numbers = members.map((m) => numberOf(m.id))
    if (numbers.some((n) => n === null)) return null
    // the part the PCR amplifies (the one that is not carried on a primer): the label and the click are its
    const main = members.find((m) => !m.carried) ?? members[0]
    return { chip: numbers.join('+'), isTube: false, label: partLabel(numberOf(main.id)! - 1, { madeBy: annealed ? 'annealed' : undefined }), partId: main.id }
  }
  const madeOf = (moleculeId: string) => plan.made?.find((m) => m.id === moleculeId)

  const steps: TubeStep[] = []
  for (const [at, product] of plan.products.entries()) {
    const amplicons = plan.amplicons.filter((a) => a.tube === product.tube)
    const rows: StepRow[] = []
    for (const a of amplicons) {
      const chip = chipOf(a.moleculeId, at, a.made === 'annealed')
      if (chip === null) return null
      const made = madeOf(a.moleculeId)
      rows.push({
        chip: chip.chip,
        isTube: chip.isTube,
        label: chip.label,
        partId: chip.partId,
        name: a.name,
        forward: a.primers[0],
        reverse: a.primers[1],
        length: a.length,
        annealed: a.made === 'annealed',
        tiles: made?.mode === 'overlap' ? made.oligos.map((i) => plan.primers[i]?.name).filter((n): n is string => !!n) : [],
      })
    }
    // what went into the reaction, found by its sequence: a PCR product of this tube, or the linear product of an earlier tube
    const taken = new Set<number>()
    const takenTubes = new Set<number>()
    const inputs: string[] = []
    const inputIsTube: boolean[] = []
    const inputTitles: string[] = []
    const inputLabels: string[] = []
    const inputPartIds: (string | null)[] = []
    for (const sequence of product.inputs) {
      const fromPcr = amplicons.findIndex((a, i) => !taken.has(i) && a.sequence === sequence)
      if (fromPcr >= 0) {
        taken.add(fromPcr)
        inputs.push(rows[fromPcr].chip)
        inputIsTube.push(rows[fromPcr].isTube)
        inputTitles.push(rows[fromPcr].isTube ? `The product of Tube ${rows[fromPcr].chip}` : rows[fromPcr].name)
        inputLabels.push(rows[fromPcr].label)
        inputPartIds.push(rows[fromPcr].partId)
        continue
      }
      // each earlier tube is taken once: two arcs with the same bases are two tubes
      const earlier = plan.products.slice(0, at).findIndex((p, k) => !p.closed && !takenTubes.has(k) && p.sequence === sequence)
      if (earlier < 0) return null
      takenTubes.add(earlier)
      inputs.push(letterOf(plan.products[earlier].tube))
      inputIsTube.push(true)
      inputTitles.push(`The product of ${plan.products[earlier].tube}`)
      inputLabels.push(plan.products[earlier].tube)
      inputPartIds.push(null)
    }
    steps.push({
      tube: product.tube,
      letter: letterOf(product.tube),
      rows,
      pcrs: rows.filter((r) => !r.annealed).length,
      annealed: rows.filter((r) => r.annealed).length,
      method: product.kind === 'gibson' ? 'Gibson' : (product.enzyme ?? 'Type IIS'),
      kind: product.kind,
      closed: product.closed,
      length: product.sequence.length,
      inputs,
      inputIsTube,
      inputTitles,
      inputLabels,
      inputPartIds,
    })
  }
  return steps
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * The one sentence of a tube: how many PCRs, then the reaction that joins the products, and what it makes. `withTube` puts the tube in front of it ("Tube A: ..."), for a plan with more than one tube.
 * "5 PCRs, then Gibson assembly of the 5 products into a circle of 10,131 bp".
 */
export function sentenceOfTube(step: TubeStep, withTube: boolean): string {
  const made = [step.pcrs > 0 ? plural(step.pcrs, 'PCR', 'PCRs') : '', step.annealed > 0 ? plural(step.annealed, 'annealed oligo pair', 'annealed oligo pairs') : ''].filter(Boolean).join(' and ')
  const reaction = step.kind === 'gibson' ? 'Gibson assembly' : `${step.method} digestion and ligation`
  const products = step.inputs.length === 1 ? 'the product' : `the ${step.inputs.length} products`
  const target = step.closed ? `a circle of ${formatNumber(step.length)} bp` : `one linear product of ${formatNumber(step.length)} bp`
  const sentence = made ? `${made}, then ${reaction} of ${products} into ${target}` : `${reaction[0].toUpperCase()}${reaction.slice(1)} of ${products} into ${target}`
  return withTube ? `${step.tube}: ${sentence}` : sentence
}

/** What stands beside the picture of the product in the line of chips: the method and what it made ("Gibson, circle of 10,131 bp"). */
export function productLabelOfTube(step: TubeStep): string {
  return `${step.method}, ${step.closed ? 'circle' : 'linear product'} of ${formatNumber(step.length)} bp`
}

/** The words of the button that shows the rows of a tube ("the 5 PCRs"; "the 3 parts" where a duplex is among them, which is no PCR). */
export function rowsLabelOfTube(step: TubeStep): string {
  const n = step.rows.length
  if (n === 1) return step.annealed === 0 ? 'the PCR' : 'the part'
  return step.annealed === 0 ? `the ${plural(n, 'PCR', 'PCRs')}` : `the ${plural(n, 'part', 'parts')}`
}
