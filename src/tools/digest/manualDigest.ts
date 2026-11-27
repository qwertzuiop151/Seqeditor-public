// "Digest this plasmid with the enzymes I picked" (2026-07-28) — the pure half.
//
// The counterpart to the planner: instead of searching for enzyme combinations that give a good
// pattern, the user names the enzymes and gets the pattern. It is the SAME route the planner already
// walks — cut positions → fragments → gel — branching only at the point where the enzyme set comes
// from, so there is no second copy of the fragment maths to keep in
// step, and the gel is the same `VirtualGel` every other tool draws.
import { cutPositionsByEnzyme, fragmentsFromCuts } from './digestModel'
import { laneCompromise } from './comparator'
import type { Enzyme } from '../../enzymes/enzymeTypes'

// `findComigrating` lives in `comparator.ts` beside the gel model it is expressed in (laneX /
// GEL_RESOLUTION), because the comparator's fallback pass needs the same reading — one definition,
// two consumers. Re-exported so it stays reachable from here, where it
// was first needed.
export { findComigrating } from './comparator'

export interface ManualDigestCut {
  enzyme: string
  /** 1-based top-strand cut positions, ascending. */
  positions: number[]
}

export interface ManualDigestResult {
  seqLen: number
  circular: boolean
  /** Fragment sizes, ascending. */
  fragments: number[]
  /** Per chosen enzyme: where it cuts. An enzyme that does not cut is listed with an empty array
   *  rather than dropped — "BamHI does not cut this plasmid" is an ANSWER, not a reason to say
   *  nothing. */
  cuts: ManualDigestCut[]
  /** Enzymes the user chose that cut nowhere in this construct.
   *
   *  A name that matches no definition AT ALL also lands here, and that conflates "never heard of
   *  this enzyme" with "this enzyme does not cut here" — only the second is safe to plan on. It is
   *  left that way DELIBERATELY: the one caller (`ManualDigestPanel`) builds `chosen` by ticking
   *  rows of the very list it passes as `enzymeDefs`, so an unknown name cannot arise, and a field
   *  no view renders would make such a name vanish from the report instead of being misdescribed.
   *  A caller that can pass free-typed names should split it out — and show it. */
  nonCutters: string[]
  /** Fragments that will not be seen: too small to stay on the gel, or too large to separate. */
  invisible: number[]
  /** Groups of fragments that would run as ONE band. Each group is the sizes that co-migrate. */
  comigrating: number[][]
}

/** Digest `sequence` with exactly the named enzymes. */
export function manualDigest(
  sequence: string,
  circular: boolean,
  enzymeDefs: Enzyme[],
  chosen: string[],
): ManualDigestResult {
  const seqLen = sequence.length
  // Only compute cuts for the enzymes actually chosen — the whole universe would be wasted work and
  // this recomputes on every tick of the checklist.
  //
  // A chosen name is resolved against the definition's own name FIRST and only then against its
  // aliases (2026-08-19). Matching the canonical name alone is right for every def set
  // that ships both spellings — our 353-enzyme universe does, which is why the panel never saw
  // this — but wrong for a set holding ONE def per enzyme, spelled the way that set spells it: the
  // filter then returns nothing and the enzyme falls through into `nonCutters`, i.e. the user is
  // told it does not cut. `fastDigestEnzymeDefs()` is exactly such a set (one def per tube, the kit
  // sheet's spelling), so any caller handing this function a restricted set would hit it.
  // Exact-name-first matters: with both spellings present, the def the user named is the one used,
  // and the name reported back is always the one they typed.
  const resolved = new Map<string, Enzyme>() // chosen name (lower) -> its definition
  for (const name of chosen) {
    const key = name.toLowerCase()
    const def =
      enzymeDefs.find((e) => String(e.name).toLowerCase() === key) ??
      enzymeDefs.find((e) => (e.aliases ?? []).some((a) => String(a).toLowerCase() === key))
    if (def) resolved.set(key, def)
  }
  // Two chosen names can be aliases of ONE definition; `cutPositionsByEnzyme` keys on the def's
  // name, so passing it twice would compute the same enzyme twice for nothing.
  const defs = [...new Set(resolved.values())]
  const byName = seqLen > 0 && defs.length > 0 ? cutPositionsByEnzyme(sequence, circular, defs) : {}

  const cuts: ManualDigestCut[] = chosen.map((name) => {
    const defName = resolved.get(name.toLowerCase())?.name
    const key = defName && Object.keys(byName).find((k) => k.toLowerCase() === String(defName).toLowerCase())
    return { enzyme: name, positions: [...(key ? byName[key] : [])].sort((a, b) => a - b) }
  })
  const nonCutters = cuts.filter((c) => c.positions.length === 0).map((c) => c.enzyme)
  // Two names for one definition report the same positions, so `merged` can hold a site twice —
  // `fragmentsFromCuts` de-duplicates (`new Set`, digestModel.ts) before it cuts, so one site cannot
  // be counted as two.
  const merged = cuts.flatMap((c) => c.positions)
  const fragments = fragmentsFromCuts(merged, seqLen, circular)

  return { seqLen, circular, fragments, cuts, nonCutters, ...laneCompromise(fragments) }
}
