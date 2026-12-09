// What the Custom cloning window reads off a plan, as plain functions (so they are tested without mounting anything): which junction sits
// after which part of the user's list, which parts the plan carries in a primer and by whom, the Tm gap inside a PCR's primer pair, and what
// a PCR runs on. The window is a view of these; none of it is decided in the component.
import type { CloningPart, CloningPlan, DesignedPrimer, Junction } from './cloningTypes'
import { enzymeGeometry } from './enzymeGeometry'
import type { AssemblyPart } from './assemblyParts'
import { findExistingOligos } from './existingOligos'
import type { Oligo } from '../../io/oligoMatch'
import { revComp } from '../../util/dna'
import type { PlanTemplate } from './planTemplates'
import { primersOfAmplicon } from './ampliconPrimers'
import { mod } from '../../util/circular'

/** The junction that follows part `index` of the user's list (the last one closes the circle), or undefined where none is physical there (inside a carried run). */
export function junctionsByPart(plan: CloningPlan | null): Map<number, Junction> {
  const out = new Map<number, Junction>()
  if (!plan) return out
  for (const j of plan.junctions) if (j.afterPart !== undefined && !out.has(j.afterPart)) out.set(j.afterPart, j)
  return out
}

/** Part id to the names of the molecules whose primers carry it, for the parts the plan does not amplify: one, or two where the part is carried half on each neighbour (the left one first). */
export function carriedHosts(plan: CloningPlan | null): Map<string, string[]> {
  const out = new Map<string, string[]>()
  if (!plan) return out
  for (const span of plan.parts) {
    const host = span.members?.find((m) => !m.carried)
    if (!host) continue
    for (const m of span.members ?? []) if (m.carried) out.set(m.id, [...(out.get(m.id) ?? []), host.name])
  }
  return out
}

/** Part id to the name of the molecule whose primer carries it, for the parts the plan does not amplify; where the part is carried half on each neighbour, both names ("A and B"). */
export function carriedBy(plan: CloningPlan | null): Map<string, string> {
  return new Map([...carriedHosts(plan)].map(([id, hosts]) => [id, hosts.join(' and ')]))
}

/**
 * The construct a part is amplified from as the planners are given it: its source, except for a part made from oligos, which has no template of its own (an overlap-extension part is amplified from
 * the part as its tiles assemble it, a duplex is no PCR), so that the oligos of the tables at its ends are found on the part itself. The ONE definition: the window makes the planners' parts with it
 * (`planInputOf`) and a saved window makes them again from the file (`cloningDocument.restoredPlanOf`).
 */
export const templateOfPlannerPart = (p: Pick<AssemblyPart, 'template' | 'madeBy'>): AssemblyPart['template'] => (p.madeBy ? undefined : p.template)

/**
 * The parts as the planners read them: each with the construct it was cut out of (its PCR template) and the oligos of the tables at its ends (existingOligos.ts): the oligo that anneals there
 * (`fixedForward` / `fixedReverse`, the outer primer of a chain in Type IIS) and the one that is exactly the part's first or last bases (`plainForward` / `plainReverse`, the primer of an end
 * that carries no overlap in Gibson). The oligo tables are read where the window is, the planners get plain data.
 */
export function planInputOf(parts: readonly AssemblyPart[], oligos: readonly Oligo[]): CloningPart[] {
  return parts.map((p) => {
    const base: CloningPart = { id: p.id, name: p.name, sequence: p.sequence, template: templateOfPlannerPart(p), ...(p.madeBy ? { madeBy: p.madeBy } : {}) }
    // a duplex has no primer to take from the tables
    const ends = oligos.length && p.madeBy !== 'annealed' ? findExistingOligos(base, oligos) : {}
    return {
      ...base,
      fixedForward: ends.forward?.sequence,
      fixedForwardName: ends.forward?.name,
      fixedReverse: ends.reverse?.sequence,
      fixedReverseName: ends.reverse?.name,
      plainForward: ends.plainForward?.sequence,
      plainForwardName: ends.plainForward?.name,
      plainReverse: ends.plainReverse?.sequence,
      plainReverseName: ends.plainReverse?.name,
    }
  })
}

/** The overhangs the user chose, keyed by the id of the part the junction follows, as the planners read them: keyed by that part's index in the list. */
export function pinsByIndex(parts: AssemblyPart[], pins: Record<string, string>): Record<number, string> {
  const out: Record<number, string> = {}
  for (const [i, p] of parts.entries()) if (pins[p.id]) out[i] = pins[p.id]
  return out
}

/**
 * The amplicon chosen to carry the overlap of the junction after each part (Gibson), by the index of the part, as the Gibson planner is given it: 'left' the amplicon before the junction, 'right' the one after it.
 * A value that is neither is no choice (a file written by another program).
 */
export function overlapPinsByIndex(parts: AssemblyPart[], sides: Record<string, string>): Record<number, 'left' | 'right'> {
  const out: Record<number, 'left' | 'right'> = {}
  for (const [i, p] of parts.entries()) if (sides[p.id] === 'left' || sides[p.id] === 'right') out[i] = sides[p.id] as 'left' | 'right'
  return out
}

/**
 * The key of the junction between two neighbouring parts. A choice made for a junction (an overhang, an enzyme) belongs to THIS pair: the overhang is read off the native bases where these two
 * parts meet, so when one of them is moved away the junction is gone and the choice is not carried to the new neighbour (cui1-04). Moved back, the pair is the junction again.
 */
export const junctionKey = (leftId: string, rightId: string): string => `${leftId}|${rightId}`

/**
 * The choices kept by junction as the window and the planners read them: by the id of the part the junction follows, for the junctions this list has (the last part follows the first).
 */
export function choicesByPart(choices: Readonly<Record<string, string>>, parts: readonly { id: string }[]): Record<string, string> {
  const out: Record<string, string> = {}
  parts.forEach((p, i) => {
    const chosen = choices[junctionKey(p.id, parts[(i + 1) % parts.length].id)]
    if (chosen) out[p.id] = chosen
  })
  return out
}

/**
 * The name the product of Custom cloning and its assembly map are written under: what the user typed in the field; else the name of the list (the design it was handed over from); else
 * "Assembly of N parts". One rule for both methods, Gibson and Type IIS.
 */
export function productNameOf(typed: string, listName: string, partCount: number): string {
  return typed.trim() || listName.trim() || `Assembly of ${partCount} parts`
}

/** The same choices without those of a part that is no longer in the list (a part that was removed takes its junctions' choices with it). */
export function choicesOfPartsThatStay(choices: Readonly<Record<string, string>>, parts: readonly { id: string }[]): Record<string, string> {
  const ids = new Set(parts.map((p) => p.id))
  return Object.fromEntries(Object.entries(choices).filter(([key]) => key.split('|').every((id) => ids.has(id))))
}

/**
 * Whether two lists are the same parts apart from whether each is written as a feature of its own (`unmarked`): the switch of the parts list changes the finished construct and
 * nothing the planners are asked, so it must not make a plan again (seconds for many parts). Every other field, the ids included, has to be the same object or value.
 */
export function samePartsApartFromTheirMarking<T extends object>(a: readonly T[], b: readonly T[]): boolean {
  const fieldsOf = (p: T) => Object.keys(p).filter((k) => k !== 'unmarked')
  return (
    a.length === b.length &&
    a.every((p, i) => {
      const [fa, fb] = [fieldsOf(p), fieldsOf(b[i])]
      return fa.length === fb.length && fa.every((k) => Object.is((p as Record<string, unknown>)[k], (b[i] as Record<string, unknown>)[k]))
    })
  )
}

/** The parts a plan was made for, with the switches of the parts as they are NOW (matched by id): the product it opens follows the switch, the plan does not. */
export function withTheMarkingOf<T extends { id: string; unmarked?: boolean }>(made: readonly T[], now: readonly { id: string; unmarked?: boolean }[]): T[] {
  return made.map((p) => {
    const current = now.find((x) => x.id === p.id)
    if (!current || !!current.unmarked === !!p.unmarked) return p
    return { ...p, unmarked: current.unmarked ? true : undefined }
  })
}

/**
 * Whether a plan made for the list `made` still says something about the list `now`. A junction is told apart by the place of the part it follows, so it does only
 * while the same parts stand in the same order: a part added, removed or moved makes it a plan for another list; a rename or a changed choice does not.
 */
export function planIsOfThisList(made: readonly { id: string }[] | null | undefined, now: readonly { id: string }[]): boolean {
  return !!made && made.length === now.length && made.every((p, i) => p.id === now[i].id)
}

/**
 * What tells one oligo of a plan from another in the maps of this file: its direction and its bases. Its name does not: the names are the user's and two oligos may carry one
 * (the window marks both, ampliconPrimers.ts), so a map keyed by name would give them one entry.
 */
export const oligoKey = (p: Pick<DesignedPrimer, 'direction' | 'sequence'>): string => `${p.direction} ${p.sequence.toUpperCase()}`

/** A PCR gap of this size (deg C) between the two primers of a pair is flagged on the primer with the lower Tm. */
const TM_GAP_FLAG = 8

/** For every oligo of a plan that is half of a PCR pair: how far its Tm lies from its partner's (keyed by `oligoKey`; none where either has no Tm). */
export function tmGaps(plan: CloningPlan): Map<string, number> {
  const out = new Map<string, number>()
  for (const a of plan.amplicons) {
    const { forward, reverse } = primersOfAmplicon(plan, a)
    if (!forward || !reverse || forward.tm == null || reverse.tm == null) continue
    out.set(oligoKey(forward), Math.abs(forward.tm - reverse.tm))
    out.set(oligoKey(reverse), Math.abs(forward.tm - reverse.tm))
  }
  return out
}

/** The oligos a Tm gap flags (keyed by `oligoKey`): of each PCR whose two primers lie more than TM_GAP_FLAG apart, the one with the lower Tm. */
export function lowerTmOligos(plan: CloningPlan): Set<string> {
  const out = new Set<string>()
  for (const a of plan.amplicons) {
    const { forward, reverse } = primersOfAmplicon(plan, a)
    if (!forward || !reverse || forward.tm == null || reverse.tm == null || Math.abs(forward.tm - reverse.tm) <= TM_GAP_FLAG) continue
    out.add(oligoKey(forward.tm < reverse.tm ? forward : reverse))
  }
  return out
}

/**
 * How many of an oligo's 3' bases pair with the template it is used on: the annealing part the design chose, plus the bases of the tail that
 * are native to the template as well (a window of the junction that lies inside the part is read off the part, so its bases pair too). Where
 * the annealing part has several sites on the template the longest stretch counts. Never less than the annealing part.
 */
export function bindingLength(sequence: string, annealingLength: number, forward: boolean, template: PlanTemplate): number {
  const seq = sequence.toUpperCase()
  const strand = (forward ? template.seq : revComp(template.seq)).toUpperCase()
  const anneal = seq.slice(seq.length - annealingLength)
  const n = strand.length
  const hay = template.circular ? strand + strand.slice(0, Math.max(0, anneal.length - 1)) : strand
  let best = annealingLength
  for (let at = hay.indexOf(anneal); at >= 0; at = hay.indexOf(anneal, at + 1)) {
    if (at >= n) break
    let k = annealingLength
    while (k < seq.length) {
      const i = at - (k - annealingLength) - 1
      const j = template.circular ? mod(i, n) : i
      if (j < 0 || strand[j] !== seq[seq.length - k - 1]) break
      k++
    }
    if (k > best) best = k
  }
  return best
}

/** For every oligo of a plan, its binding length on the template of the PCR it belongs to (see bindingLength), keyed by `oligoKey`. */
export function bindingLengths(plan: CloningPlan, templates: Map<string, PlanTemplate>): Map<string, number> {
  const out = new Map<string, number>()
  for (const a of plan.amplicons) {
    const t = templates.get(a.moleculeId)
    if (!t) continue
    const ends = primersOfAmplicon(plan, a)
    for (const [p, forward] of [[ends.forward, true], [ends.reverse, false]] as const) {
      if (p) out.set(oligoKey(p), bindingLength(p.sequence, p.annealing.length, forward, t))
    }
  }
  return out
}

/** How many 3' bases of an oligo pair with its template, as `bindingLengths` read them; the annealing part the design chose where the oligo is in no PCR of the plan. */
export const pairedBases = (binding: ReadonlyMap<string, number>, p: DesignedPrimer): number => binding.get(oligoKey(p)) ?? p.annealing.length

/**
 * What a PCR of the plan runs on, in words: the source construct of a part, or the product of an earlier reaction. A part that has no template
 * (its source was too large to keep, or could not be stored) is its own template, whatever its source says: the source is where it came from.
 */
export function templateLabel(plan: CloningPlan, parts: AssemblyPart[], amplicon: CloningPlan['amplicons'][number]): string {
  // a part made from oligos has no template: its duplex is made of two annealed oligos, an overlap-extension part is amplified from what its tiles assemble
  if (amplicon.made === 'annealed') return 'annealed oligos'
  const tiled = plan.made?.find((m) => m.id === amplicon.moleculeId && m.mode === 'overlap')
  if (tiled) return `assembled from ${tiled.oligos.length} oligos`
  const part = parts.find((p) => p.id === amplicon.moleculeId)
  if (part) return (part.template && part.source) || 'the part itself'
  const product = plan.products.find((p) => p.outputId === amplicon.moleculeId)
  return product ? `product of ${product.tube}` : amplicon.template
}

/** What a stretch of an oligo is for. */
export type OligoRole = 'clamp' | 'site' | 'spacer' | 'overhang' | 'overlap' | 'tail' | 'template'

export interface OligoSegment {
  text: string
  role: OligoRole
  /** Whether these bases pair with the template (the binding length of the oligo reaches them). */
  binds: boolean
}

/**
 * An oligo cut into runs by what each base is for, 5' to 3': clamp, recognition site, spacer and overhang of a Type IIS tail, the overlap of a
 * Gibson tail, bases a tail carries otherwise, and the part that anneals. Where the enzyme's site is in the oligo the tail is read from it;
 * a tail without one is an overlap. `binding` is the number of 3' bases that pair with the template (bindingLength), which can reach back
 * into the overhang: those bases keep their role and are marked as pairing.
 */
export function oligoSegments(primer: DesignedPrimer, enzymeName: string | undefined, binding: number): OligoSegment[] {
  const seq = primer.sequence.toUpperCase()
  const n = seq.length
  const tailLen = n - primer.annealing.length
  const roles: OligoRole[] = Array.from({ length: n }, (_, i) => (i >= tailLen ? 'template' : 'overlap'))
  const g = enzymeName ? enzymeGeometry(enzymeName) : null
  const at = g ? seq.slice(0, tailLen).indexOf(g.site) : -1
  if (g && at >= 0) {
    let i = 0
    const run = (len: number, role: OligoRole) => {
      for (let k = 0; k < len && i < tailLen; k++) roles[i++] = role
    }
    run(at, 'clamp')
    run(g.site.length, 'site')
    run(g.spacerLen, 'spacer')
    run(g.overhangLen, 'overhang')
    run(tailLen - i, 'tail')
  } else if (primer.presents) {
    // an oligo of an annealed duplex: its first bases are the overhang it presents to the neighbour, the rest pairs with the other oligo of the duplex
    for (let i = 0; i < Math.min(primer.presents, tailLen); i++) roles[i] = 'overhang'
  } else if (primer.carried) {
    // a tail without a site is an overlap, except the bases at its 3' end that are a short part the primer carries: the molecule's own bases, "tail" here
    for (let i = Math.max(0, tailLen - primer.carried); i < tailLen; i++) roles[i] = 'tail'
  }
  const out: OligoSegment[] = []
  for (let i = 0; i < n; i++) {
    const binds = i >= n - binding
    const last = out[out.length - 1]
    if (last && last.role === roles[i] && last.binds === binds) last.text += seq[i]
    else out.push({ text: seq[i], role: roles[i], binds })
  }
  return out
}

/**
 * How many of an oligo's 3' bases pair with the template AND belong to the part it anneals to (`ownPart`, the part of the first base of the annealing part). The binding length (`bindingLength`) reaches
 * past the annealing part into the tail while the bases keep matching the template, and where the bases there are those of ANOTHER part (a short part the oligo carries, the neighbour where the overhang lies
 * inside it) the first of them can match the template by chance: it pairs, but it is the other part's base, and two parts share no base (03.12.2026: the first base of a carried TEV site was drawn \"annealed\"
 * and as TEV at once). `paired` is the binding length, `annealing` the annealing part the design chose, `partOfExtension(e)` the part of the e-th base beyond the annealing part (0 = the base next to it), or
 * undefined where no part says. The pairing counts as far as the bases stay in the own part: a window of the junction inside that part is that part's own and stays paired; from the first base of another part
 * on, nothing more is the oligo's own pairing, whatever the bases match.
 */
export function pairedBasesOfTheOwnPart(paired: number, annealing: number, ownPart: string | undefined, partOfExtension: (e: number) => string | undefined): number {
  const extra = paired - annealing
  if (extra <= 0 || ownPart === undefined) return paired
  let legit = 0
  while (legit < extra && partOfExtension(legit) === ownPart) legit++
  return annealing + legit
}

/**
 * The words under a stretch of an oligo in its diagram: what it is for, with the length where the length is the point.
 * A "tail" stretch is made of the construct's OWN bases, not of added ones (clamp, spacer and recognition site are the added bases, and the enzyme cuts them off): it is named after the
 * part its bases come from (`origin`, "P1, 3 nt"), or "native" where the part is not known. The word "tail" alone read as random nucleotides put in by faulty code (25.11.2026).
 */
export function oligoSegmentLabel(s: OligoSegment, enzyme: string | undefined, origin?: string): string {
  const n = s.text.length
  switch (s.role) {
    case 'clamp':
      return 'clamp'
    case 'site':
      return `${enzyme ?? 'enzyme'} site`
    case 'spacer':
      return 'spacer'
    case 'overhang':
      return 'overhang'
    case 'overlap':
      return `overlap ${n} nt`
    case 'tail':
      return origin ? `${origin}, ${n} nt` : `native, ${n} nt`
    case 'template':
      return `anneals ${n} nt`
  }
}

/**
 * What the note of a "tail" stretch says: whose bases they are and why the oligo carries them. `origin` is the part they come from (unknown for a short part an oligo carries),
 * `pairs` whether they also pair with the template (the oligo's own part) or lie beyond it (the neighbouring part).
 */
export function oligoTailNote(n: number, origin: string | undefined, pairs: boolean): string {
  if (!origin) return `${n} nt of the construct's own sequence (a short part this oligo carries), not added bases.`
  if (pairs) return `${n} nt of ${origin}: bases of the construct itself that also pair with the template.`
  return `${n} nt of ${origin}: bases of the construct itself, not added bases. The overhang lies inside ${origin}, so the oligo carries the bases in front of it.`
}

/**
 * The line above the junction lines that says what a stretch named after a part is (the hover note of the stretch is not shown by the embedded sequence view, so the explanation has to stand on
 * the screen): bases of the construct itself, not added ones. Shown only where a junction line draws such a stretch (`JunctionLine.ownBases`).
 */
export const OWN_BASES_LEGEND =
  'Stretches named after a part (for example P1, 3 nt) or marked native are bases of the construct itself, not added bases. Where the overhang lies inside the neighbouring part, the oligo carries the bases in front of it.'

/** The colour of each role, for the text of an oligo and for the features drawn on the junction lines. */
export const OLIGO_ROLE_COLOR: Record<OligoRole, string> = { clamp: '#8b93a1', site: '#e4a15c', spacer: '#6aa9ff', overhang: '#6fcf97', overlap: '#6fcf97', tail: '#c792ea', template: '#9fb0cc' }

/**
 * The order in which the junctions of a plan are listed: the one at the TOP of the ring first, then along the ring. The ring starts at the top with the first part, so the junction in front of the first part (the
 * one that closes the circle) is the first thing on the ring and the first of the list (03.12.2026: "what is on top in a circle is the beginning, not the end"). Returns indexes into `junctions`.
 */
export function junctionListOrder(junctions: readonly Pick<Junction, 'rightPart'>[], firstPart: string | undefined): number[] {
  const order = junctions.map((_, i) => i)
  const top = firstPart === undefined ? -1 : junctions.findIndex((j) => j.rightPart === firstPart)
  if (top > 0) {
    order.splice(top, 1)
    order.unshift(top)
  }
  return order
}
