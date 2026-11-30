// Type IIS design of ONE reaction (a "tube"): the molecules to join, the overhang at every junction and the two primers
// of every molecule. The overhang is READ OFF THE NATIVE SEQUENCE at the junction (the last bases of the part before,
// the first of the part after, or both), never invented, so the finished molecule equals the intended construct and
// nothing is inserted between the parts. Candidates are every window of k bases within `overhangReach` of the junction;
// each is screened (no palindrome, no run of three, 1 to k-1 G/C), its two primers are designed (a window that leaves a
// primer without a valid annealing part is no candidate), and the set of overhangs of the tube is chosen so that no
// two of them can be mistaken for one another (they differ from each other and from each other's reverse complement at
// `overhangDistance` positions) and no two windows overlap.
import { gcCount, revComp } from '../../util/dna'
import type { Tpl } from './primerDesign'
import type { EnzymeGeometry } from './enzymeGeometry'
import { fixedOuterPrimer, forwardPrimer, reversePrimer, type Molecule, type PrimerDesign } from './typeIISPrimers'
import { chooseWindows, junctionCandidates, type CandidateSet, type WindowCandidate, type WindowPair } from './typeIISWindows'
import { contextOf, duplexOf, duplexProblems, type Duplex } from './annealedDuplex'
import { CLAMP_WINDOW } from './shortParts'
import type { CloningRules, MadeBy } from './cloningTypes'

export interface TubeInput {
  target: string
  molecules: Molecule[]
  /**
   * Which molecules are made from oligos (same order): an annealed duplex is no PCR, so it has no template and no primer, and its two oligos present the overhangs of the windows chosen at its two
   * junctions. It needs a neighbour on both sides in this reaction (a ring, or the inside of a chain).
   */
  made?: (MadeBy | undefined)[]
  /** What each molecule is amplified from (same order): the molecule's own sequence or a Tpl (a source plasmid, a first-step product). */
  templates: (string | Tpl)[]
  /** A ring: the last molecule joins the first. Otherwise a chain with plain outer primers. */
  closed: boolean
  /** A chain's outer primers may carry a tail (the overlap of a Gibson reaction that follows): per molecule, only the chain's two ends are used. */
  outer?: { left: string; right: string }[]
  /** Existing oligos for the outer ends of a chain (per molecule, only the chain's two ends are used). */
  fixedOuter?: { left?: string; right?: string; leftName?: string; rightName?: string }[]
  /** The overhang chosen for each junction (index = junction after molecule i), where there is one. */
  pins?: (string | undefined)[]
  geo: EnzymeGeometry
  /** One pot: the enzyme that cuts each junction (index = junction after molecule i). Without it every junction is cut by `geo`. */
  geos?: EnzymeGeometry[]
  /** One pot: the recognition sites of every enzyme in the tube (default: those of `geos`). */
  tubeSites?: string[]
  /** Candidate windows already worked out for an earlier assignment of enzymes to the same junctions, to be reused (keyed by junction, enzyme and chosen overhang). */
  cache?: Map<string, CandidateSet>
  /**
   * What names junction `i` of this tube in `cache`, where the cache is shared with other tubes (the arcs of the many groupings of one search): the junction
   * the same two parts make wherever they stand. Default: the place `i` in this tube, right for a cache that only this tube's family fills.
   */
  junctionId?: (i: number) => string
  rules: CloningRules
}

export interface TubeDesign {
  /** Per molecule: its forward and reverse primer; for an annealed duplex (`made`) its top and its bottom oligo, and the duplex itself. */
  primers: { molecule: Molecule; forward: PrimerDesign; reverse: PrimerDesign; made?: 'annealed'; duplex?: Duplex }[]
  /** Per junction (after molecule i; the last closes a ring): the chosen window, and every overhang a window of this junction can read, best first (what the user may choose instead). */
  junctions: { after: number; window: WindowCandidate; geo: EnzymeGeometry; alternatives: string[] }[]
}

export type TubeResult = { ok: true; design: TubeDesign } | { ok: false; reason: string; details: string[] }

export function designTube(input: TubeInput): TubeResult {
  const { target, molecules, templates, closed, geo, rules } = input
  const n = target.length
  const g = molecules.length
  const junctionCount = closed ? g : g - 1
  const sets: CandidateSet[] = []
  const alternatives: string[][] = []
  // one pot: each junction is cut by its own enzyme, and a tail must not form a site of any other enzyme of the tube
  const geoAt = (i: number) => input.geos?.[i] ?? geo
  const tubeSites = input.tubeSites ?? input.geos?.map((x) => x.site) ?? []
  const othersAt = (i: number) => [...new Set(tubeSites)].filter((s) => s !== geoAt(i).site)
  // an annealed duplex has no primers: the windows of its two junctions are its overhangs, chosen together (see `pairs`)
  const isMade = (i: number) => input.made?.[i] === 'annealed'
  if (!closed && (isMade(0) || isMade(g - 1))) {
    return { ok: false, reason: `${molecules[isMade(0) ? 0 : g - 1].name} is made from annealed oligos and stands at the end of its reaction: an annealed duplex needs a neighbour on both sides in its reaction`, details: [] }
  }
  const candidatesAt = (i: number, pin: string | undefined): CandidateSet => {
    const sides = { left: isMade(i), right: isMade((i + 1) % g) }
    const key = `${input.junctionId?.(i) ?? i}|${geoAt(i).name}|${pin ?? ''}|${sides.left ? 'L' : ''}${sides.right ? 'R' : ''}`
    const hit = input.cache?.get(key)
    if (hit) return hit
    const made = junctionCandidates(target, molecules[i], templates[i], molecules[(i + 1) % g], templates[(i + 1) % g], geoAt(i), rules, pin, othersAt(i), sides)
    input.cache?.set(key, made)
    return made
  }
  for (let i = 0; i < junctionCount; i++) {
    sets.push(candidatesAt(i, input.pins?.[i]))
    // what the user may choose at this junction does not shrink to the one overhang already chosen
    alternatives.push((input.pins?.[i] ? candidatesAt(i, undefined) : sets[i]).candidates.map((c) => c.seq))
  }
  const details: string[] = []
  for (let i = 0; i < sets.length; i++) {
    if (!sets[i].candidates.length) {
      const why = Object.entries(sets[i].rejected).map(([r, c]) => `${c}x ${r}`).join('; ')
      const pin = input.pins?.[i]
      const where = `${molecules[i].name} | ${molecules[(i + 1) % g].name}`
      return {
        ok: false,
        reason: pin ? `the chosen overhang ${pin} cannot be used at the junction ${where} with ${geoAt(i).name}` : `no ${geoAt(i).overhangLen}-nt overhang is possible at the junction ${where} with ${geoAt(i).name}`,
        details: [why || (pin ? `${pin} does not occur within ${rules.overhangReach} nt of the junction` : '')].filter(Boolean),
      }
    }
    details.push(`${molecules[i].name} | ${molecules[(i + 1) % g].name}: ${sets[i].candidates.length} usable windows`)
  }
  // The windows around an annealed duplex are chosen together: its oligos run from one window to the other, so their lengths, the clamp at their 3' ends and the recognition sites of the tube's enzymes
  // are a property of the PAIR (annealedDuplex.ts). Every enzyme of the tube counts: a site of one of them in an oligo would be cut in the reaction.
  const allSites = [...new Set([geo.site, ...tubeSites])]
  const reachOfSites = Math.max(...allSites.map((s) => s.length)) - 1
  const duplexAt = (d: number, l: WindowCandidate, r: WindowCandidate): { duplex: Duplex | null; problems: ReturnType<typeof duplexProblems> | null } => {
    const lw = { start: l.start, seq: l.seq }
    const duplex = duplexOf(target, molecules[d], lw, { start: r.start, seq: r.seq })
    return { duplex, problems: duplex ? duplexProblems(duplex, contextOf(target, lw, duplex, reachOfSites), allSites, rules) : null }
  }
  const pairs: WindowPair[] = []
  for (let d = 0; d < g; d++) {
    if (!isMade(d)) continue
    pairs.push({
      junctions: [(d - 1 + g) % g, d],
      ok: (l, r, strict) => {
        const { problems } = duplexAt(d, l, r)
        return !!problems && !problems.hard.length && (!strict || !problems.clamp.length)
      },
    })
  }
  const chosen = chooseWindows(sets, n, rules, pairs)
  if (!chosen) {
    // where the duplexes are the reason (the windows alone would do), say what the best windows give: the numbers of the first oligos that break a rule
    if (pairs.length && chooseWindows(sets, n, rules)) {
      const lines: string[] = []
      for (const p of pairs) {
        const d = p.junctions[1]
        const best = duplexAt(d, sets[p.junctions[0]].candidates[0], sets[p.junctions[1]].candidates[0])
        const why = best.duplex ? [...(best.problems?.hard ?? []), ...(best.problems?.clamp ?? [])] : ['the two windows leave no core between them']
        lines.push(`${molecules[d].name}: ${why.join('; ')}`)
      }
      return { ok: false, reason: `the annealed oligos of ${pairs.map((p) => molecules[p.junctions[1]].name).join(', ')} cannot keep the rules between any two overhang windows of their junctions`, details: [...lines, ...details] }
    }
    const lengths = [...new Set(Array.from({ length: junctionCount }, (_, i) => geoAt(i).overhangLen))].sort((x, y) => x - y)
    const what = lengths.length > 1 ? `${lengths.join('-nt and ')}-nt overhangs that cannot pair with one another` : `${lengths[0]}-nt overhangs that differ from each other at ${rules.overhangDistance} positions`
    return { ok: false, reason: `the junctions of this reaction have no set of ${what}`, details }
  }
  const primers: TubeDesign['primers'] = []
  for (let i = 0; i < g; i++) {
    const m = molecules[i]
    const leftWindow = closed || i > 0 ? chosen[(i - 1 + junctionCount) % junctionCount] : null
    const rightWindow = closed || i < g - 1 ? chosen[i % junctionCount] : null
    if (isMade(i) && leftWindow && rightWindow) {
      // the two oligos of the duplex, cut from the construct between the two windows; a clamp that misses is labelled on the oligo (the rules allow it only where the plan is made with the misses accepted)
      const { duplex, problems } = duplexAt(i, leftWindow, rightWindow)
      if (!duplex) return { ok: false, reason: `the two windows around ${m.name} leave no core between them`, details }
      const misses = (which: string) => (problems?.clamp ?? []).filter((c) => c.includes(`${which} oligo`)).map((c) => c.replace(`the last five nt of the ${which} oligo`, 'the last five nt'))
      const oligo = (direction: 'forward' | 'reverse', sequence: string, tail: string, annealing: string, which: string): PrimerDesign => ({
        sequence,
        tail,
        annealing,
        annealingGc: gcCount(annealing),
        clampGc: gcCount(sequence.slice(-CLAMP_WINDOW)),
        tm: null,
        direction,
        presents: tail.length,
        madeFor: 'annealed',
        ...(misses(which).length ? { notes: misses(which) } : {}),
      })
      primers.push({
        molecule: m,
        forward: oligo('forward', duplex.top, duplex.leftOverhang, duplex.core, 'top'),
        reverse: oligo('reverse', duplex.bottom, revComp(duplex.rightOverhang), revComp(duplex.core), 'bottom'),
        made: 'annealed',
        duplex,
      })
      continue
    }
    let forward: PrimerDesign
    let reverse: PrimerDesign
    if (leftWindow) {
      if (!leftWindow.forward) return { ok: false, reason: `no forward primer was designed for ${m.name}`, details }
      forward = leftWindow.forward
    } else {
      const fixed = input.fixedOuter?.[i]?.left
      const plain = fixed ? fixedOuterPrimer(templates[i], fixed, 'forward', m.name, input.fixedOuter?.[i]?.leftName) : forwardPrimer(target, m, templates[i], null, null, rules, input.outer?.[i]?.left ?? '', geo.site)
      if (!plain.ok) return { ok: false, reason: `the outer primer at the start of ${m.name} cannot be designed: ${plain.reason}`, details }
      forward = plain.primer
    }
    if (rightWindow) {
      if (!rightWindow.reverse) return { ok: false, reason: `no reverse primer was designed for ${m.name}`, details }
      reverse = rightWindow.reverse
    } else {
      const fixed = input.fixedOuter?.[i]?.right
      const plain = fixed ? fixedOuterPrimer(templates[i], fixed, 'reverse', m.name, input.fixedOuter?.[i]?.rightName) : reversePrimer(target, m, templates[i], null, geo.overhangLen, null, rules, input.outer?.[i]?.right ?? '', geo.site)
      if (!plain.ok) return { ok: false, reason: `the outer primer at the end of ${m.name} cannot be designed: ${plain.reason}`, details }
      reverse = plain.primer
    }
    primers.push({ molecule: m, forward, reverse })
  }
  return { ok: true, design: { primers, junctions: chosen.map((window, i) => ({ after: i, window, geo: window.geo, alternatives: [...new Set(alternatives[i])] })) } }
}
