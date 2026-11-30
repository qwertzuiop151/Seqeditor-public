// What the window shows about the selected plasmids, as one pure function: the ring if one closes,
// otherwise the chains, the open ends and the folder fragments that would fill each gap. Facts only
//: nothing is ranked away silently, and nothing is judged.
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { revComp } from '../../util/dna'
import {
  chainsOf,
  digestPart,
  orientRing,
  solveRings,
  takesPartInAnAssembly,
  type Chain,
  type PartDigest,
  type Ring,
  type SourcePart,
} from './assemble'
import { fragmentsBetween, fragmentsFrom, fragmentsInto, fragmentsThatFit, type IndexedFragment, type UsedLink } from './fragmentIndex'
import { overhangOrder, type OverhangSystem } from './overhangSystems'

export interface Gap {
  /** Overhang the existing chain ends in. */
  from: string
  /** Overhang the next part has to begin with. */
  to: string
  candidates: IndexedFragment[]
}

/** A chain end that no gap above joins: what could follow its right end, or precede its left end. */
export interface OpenEnd {
  side: 'after' | 'before'
  overhang: string
  candidates: IndexedFragment[]
}

export interface PartNote {
  partId: string
  partName: string
  text: string
}

export interface AssemblyState {
  digests: PartDigest[]
  notes: PartNote[]
  ring: Ring | null
  /**
   * Closed rings WITHOUT a recognition site left besides `ring` (more than one is normal where overhangs are shared or reverse complements of one another). A ring that still
   * has a site is cut again by the reaction, so it is no second product and is not counted: the ring of the discarded backbones, which every ordinary assembly makes, is one.
   */
  otherRings: number
  truncated: boolean
  chains: Chain[]
  gaps: Gap[]
  ends: OpenEnd[]
  /** The slots the chosen parts occupy (the ring's placements, else the chains' links). */
  used: UsedLink[]
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * What the window says where no ring closed. A search that stopped before it had tried every arrangement has not shown that
 * no ring exists, so it says that instead of the plain statement (the sentence states the condition that was tested).
 */
export const noRingMessage = (truncated: boolean): string => (truncated ? 'No closed ring found; the search stopped before every arrangement was checked' : 'No closed ring')

/**
 * What the assembly panel says where there is nothing to assemble. It says how many parts ARE chosen (whole-app review stage 2, ggB-07): the panel used to say "No parts
 * selected." whenever the assembly could not be made, which is also so while parts are chosen and the system's enzyme is unknown, with the Clear button beside it.
 * Where none is chosen it says what to DO, not the state (UI prototype P11, a project rule): the rows of the list are the way in, and nothing else on the screen said that a click on a row adds the part.
 */
/**
 * Is the search field of the window the next step? Until a part is chosen it is (where the next step is a field, that field carries the emphasis of the next step, ui/nextStepField.tsx), and while text
 * is typed the list beside it is. Once the assembly has parts, the next step is a button (a chip that fills a gap, then Open product), and the field is the optional way to find another part.
 */
export const searchIsTheNextStep = (chosenParts: number, query: string): boolean => chosenParts === 0 && query === ''

export const noAssemblyMessage = (chosen: number): string => (chosen === 0 ? 'Select a fragment to start the assembly.' : chosen === 1 ? 'One part selected.' : `${chosen} parts selected.`)

/**
 * Why "Open product" is not available, or null where it is. The product is the ring that the chosen parts close, and only a ring that keeps no recognition site is a product: the reaction
 * cuts a ring that still has one again. The text is the title of the disabled button, and it names the condition that was tested.
 */
export const productUnavailableReason = (ring: Pick<Ring, 'sites'> | null, enzymeName: string | undefined): string | null =>
  !ring ? 'Requires a closed ring.' : ring.sites > 0 ? `The ring still carries ${enzymeName ?? 'recognition'} sites.` : null

/**
 * `containerIds`: the plasmids whose slot holds a placeholder gene (an empty vector). Their slot is a container, not a
 * competing part, so it occupies nothing when the suggestions are filtered, as in the list of fragments
 * (`fragmentsThatFit`, one rule for both).
 */
export function assemblyState(
  parts: readonly SourcePart[],
  enzyme: Enzyme,
  system: OverhangSystem | undefined,
  index: readonly IndexedFragment[],
  containerIds: ReadonlySet<string> = new Set(),
): AssemblyState {
  const digests = parts.map((p) => digestPart(p, enzyme))
  const notes: PartNote[] = []
  for (const d of digests) {
    const base = { partId: d.part.id, partName: d.part.name }
    if (d.layout.blunt) notes.push({ ...base, text: `${enzyme.name} leaves no overhang` })
    else if (d.layout.sites !== 2) notes.push({ ...base, text: d.layout.sites === 0 ? `no ${enzyme.name} site` : plural(d.layout.sites, `${enzyme.name} site`) })
  }
  const solvable = parts.length >= 2 && digests.every(takesPartInAnAssembly)
  const found = solvable ? solveRings(digests, enzyme) : { rings: [], total: 0, siteFree: 0, truncated: false }
  const ring = found.rings.length ? orientRing(found.rings[0], overhangOrder(system)) : null
  const otherRings = found.siteFree - (ring && ring.sites === 0 ? 1 : 0)

  let chains: Chain[] = []
  const gaps: Gap[] = []
  const ends: OpenEnd[] = []
  if (!ring) {
    chains = chainsOf(digests)
    const taken = new Set(parts.map((p) => p.id))
    const order = overhangOrder(system)
    // The ends of the chains as they are stored that a gap joins (by overhang): those are not listed again as open ends.
    const coveredRight = new Set<string>()
    const coveredLeft = new Set<string>()
    if (chains.length === 1) {
      // One chain: its right end against its own left end (it only has to close).
      const [c] = chains
      const candidates = fragmentsBetween(index, c.right, c.left, taken)
      if (candidates.length) gaps.push({ from: c.right, to: c.left, candidates })
    } else {
      // Several chains: every right end against every OTHER chain's left end, and each chain also READ THE OTHER WAY ROUND (whole-app review stage 2, gg-03): a chain is
      // read in the direction its first plasmid is stored in, which says nothing about how it has to lie in the ring, so a plasmid stored as the reverse complement of
      // its neighbour made a chain that lay opposite and was never paired. The junction between two chain ends is the same one read from the other strand
      // ((x, y) and (rc(y), rc(x)) take the same fragments, `fragmentsBetween`), so it is named once, in the reading that the system's own order names forward.
      const seen = new Set<string>()
      const named = (x: string, y: string) => Number(order.has(x)) + Number(order.has(y))
      for (const [flipA, flipB] of [[false, false], [false, true], [true, false], [true, true]] as const) {
        chains.forEach((a, i) => {
          chains.forEach((b, j) => {
            if (i === j) return
            const from = flipA ? revComp(a.left) : a.right
            const to = flipB ? revComp(b.right) : b.left
            const key = [`${from}|${to}`, `${revComp(to)}|${revComp(from)}`].sort()[0]
            if (seen.has(key)) return
            seen.add(key)
            const candidates = fragmentsBetween(index, from, to, taken)
            if (!candidates.length) return
            // the same junction read from the other strand, if that reading is the one the system names forward
            const [gapFrom, gapTo] = named(revComp(to), revComp(from)) > named(from, to) ? [revComp(to), revComp(from)] : [from, to]
            gaps.push({ from: gapFrom, to: gapTo, candidates })
            ;(flipA ? coveredLeft : coveredRight).add(flipA ? a.left : a.right)
            ;(flipB ? coveredRight : coveredLeft).add(flipB ? b.right : b.left)
          })
        })
      }
    }
    // The next step of an open end: the parts that can follow its right end or precede its left end.
    // With SEVERAL chains a gap between two of them is the sharper answer, so an end a gap covers is left
    // out. A SINGLE chain only has the gap that closes it on itself, and that one must not hide the
    // continuations (2026-10-22, chain A to F: only the two F to A backbones were offered, not the
    // F to G modules); there the gap's own candidates are simply not repeated.
    const joinedRight = coveredRight
    const joinedLeft = coveredLeft
    const inGap = new Set(gaps.flatMap((g) => g.candidates.map((c) => c.partId)))
    const chosen = chains.flatMap((c) => c.links.map((l) => ({ partId: l.partId, left: l.left, right: l.right })))
    const open = (list: IndexedFragment[]) => fragmentsThatFit(list.filter((c) => !inGap.has(c.partId)), chosen, containerIds)
    const seenEnd = new Set<string>()
    for (const c of chains) {
      if (!joinedRight.has(c.right) && !seenEnd.has(`after|${c.right}`)) {
        seenEnd.add(`after|${c.right}`)
        const candidates = open(fragmentsFrom(index, c.right, taken))
        if (candidates.length) ends.push({ side: 'after', overhang: c.right, candidates })
      }
      if (!joinedLeft.has(c.left) && !seenEnd.has(`before|${c.left}`)) {
        seenEnd.add(`before|${c.left}`)
        const candidates = open(fragmentsInto(index, c.left, taken))
        if (candidates.length) ends.push({ side: 'before', overhang: c.left, candidates })
      }
    }
  }
  const used: UsedLink[] = ring
    ? ring.placements.map((p) => ({ partId: p.part.id, left: p.left, right: p.right }))
    : chains.flatMap((c) => c.links.map((l) => ({ partId: l.partId, left: l.left, right: l.right })))
  return { digests, notes, ring, otherRings, truncated: found.truncated, chains, gaps, ends, used }
}
