// Short parts (an RBS, a linker, a tag, a spacer) cannot be amplified by PCR: a product of 30 bp has no room for two annealing parts, and
// an AT-rich 40 bp stretch has no annealing part that satisfies the lab's G/C rules. The bench answer is to put such a part on the 5'
// tail of a neighbour's primer, so that the neighbour's PCR product carries it. This file decides which parts are carried and by which
// neighbour; the planners then see the carried part as a part of the neighbour's molecule (CloningPart.carriedLeft / carriedRight) and
// design the tail, the junction and the simulation as for any other molecule.
//
//   - a part shorter than two annealing parts plus a margin (`minAmplifiableLength`) is carried;
//   - when no plan exists, a part up to `MAX_CARRIED` bases whose ends take no primer (`canTakePrimers`) is carried as well;
//   - when no plan exists even so, a part of more than `MAX_CARRIED` and up to `maxSplitPart` bases whose ends take no primer is carried HALF ON EACH NEIGHBOUR: it is cut at a point (`splitPoints`,
//     shortParts.ts) and its first piece rides on the 5' tail of the left neighbour's reverse primer, its second piece on the 5' tail of the right neighbour's forward primer. The junction of the
//     two neighbours is then made AT the cut (a Gibson overlap, a Type IIS window), carried by one primer, so that no two oligos point the same way over the same bases;
//   - the host is a neighbour in list order (the first part goes to the part after it, the last to the part before it, so that the construct
//     starts where the list does), every way to split a run of carried parts between its two neighbours is tried, and the plan with fewest
//     problems and shortest oligos wins;
//   - a circle has no first part: where no plan exists that way (the short parts at the start of the list together are more than one primer
//     tail can hold, and the same circle written from another part plans), the runs at the two ends of the list are one run ROUND THE ORIGIN,
//     whose parts may ride on the part before it too (`wrap`: the plan then starts at the first molecule, a rotation of the list's circle).
import { cleanBases } from '../../util/dna'
import { forwardAnnealing, plainTpl, reverseAnnealing, type Tpl } from './primerDesign'
import { splitPoints } from './shortParts'
import { DEFAULT_RULES, type CarriedPart, type CloningPart, type CloningRules } from './cloningTypes'

/** The longest part a primer tail carries: an oligo is 120 nt at most, and the tail shares it with the annealing part, the clamp and the site (the default of `CloningRules.maxCarried`). */
export const MAX_CARRIED = DEFAULT_RULES.maxCarried
/** The most ways to hand carried parts to their neighbours that are planned. */
export const MAX_VARIANTS = 32

/** A part this short has no room for two annealing parts: it is carried, not amplified. */
export const minAmplifiableLength = (rules: CloningRules): number => 2 * rules.minAnnealLen + 10

const lengthOf = (p: CloningPart): number => cleanBases(p.sequence).length

/** Whether both ends of the part take a primer by the lab's rules (a tail of 25 nt in front is assumed). Used only where planning without it failed. */
export function canTakePrimers(part: CloningPart, rules: CloningRules = DEFAULT_RULES): boolean {
  const seq = cleanBases(part.sequence)
  if (!seq) return false
  const t: Tpl = part.template ? { seq: cleanBases(part.template.sequence), circular: part.template.circular, offset: part.template.start, length: seq.length } : plainTpl(seq)
  return forwardAnnealing(t, 0, 25, rules).ok && reverseAnnealing(t, seq.length, 25, rules).ok
}

/**
 * Why an end of the part takes no primer, for an end where none does: the reason the annealing search gives, tried at the end itself and at
 * every start up to `reach` bases inside it (a Type IIS window moves the annealing part that far). Undefined where an annealing part exists.
 */
export function primerObstacles(part: CloningPart, rules: CloningRules = DEFAULT_RULES, reach = rules.overhangReach + 4): { forward?: string; reverse?: string } {
  const seq = cleanBases(part.sequence)
  if (!seq) return {}
  const t: Tpl = part.template ? { seq: cleanBases(part.template.sequence), circular: part.template.circular, offset: part.template.start, length: seq.length } : plainTpl(seq)
  let forward: string | undefined
  let reverse: string | undefined
  for (let d = 0; d <= reach; d++) {
    const f = forwardAnnealing(t, d, 25, rules)
    if (f.ok) {
      forward = undefined
      break
    }
    forward = f.reason
  }
  for (let d = 0; d <= reach; d++) {
    const r = reverseAnnealing(t, seq.length - d, 25, rules)
    if (r.ok) {
      reverse = undefined
      break
    }
    reverse = r.reason
  }
  return { forward, reverse }
}

/** The ids of the parts too short to be amplified. A part that is made another way (`madeBy`) is never carried: the user chose how it is made. */
export function tooShortToAmplify(parts: CloningPart[], rules: CloningRules = DEFAULT_RULES): Set<string> {
  return new Set(parts.filter((p) => !p.madeBy && lengthOf(p) < minAmplifiableLength(rules)).map((p) => p.id))
}

/** The parts that were long enough but whose ends take no primer, and that a tail can carry. */
export function unprimableButCarriable(parts: CloningPart[], already: Set<string>, rules: CloningRules = DEFAULT_RULES): Set<string> {
  return new Set(parts.filter((p) => !p.madeBy && !already.has(p.id) && lengthOf(p) <= rules.maxCarried && !canTakePrimers(p, rules)).map((p) => p.id))
}

/**
 * The parts of more than `maxCarried` and up to `maxSplitPart` bases whose ends take no primer: too long for one neighbour's primer and too short to need a way of their own, they are carried
 * half on each neighbour (see the header). A part that takes primers is a PCR part as ever.
 */
export function unprimableButSplittable(parts: CloningPart[], already: Set<string>, rules: CloningRules = DEFAULT_RULES): Set<string> {
  return new Set(parts.filter((p) => !p.madeBy && !already.has(p.id) && lengthOf(p) > rules.maxCarried && lengthOf(p) <= rules.maxSplitPart && !canTakePrimers(p, rules)).map((p) => p.id))
}

/** What a carried part is called inside the name of the molecule that carries it: a piece of a split part says which of the two it is ("X (1 of 2)"). */
export const carriedLabel = (c: Pick<CarriedPart, 'name' | 'piece'>): string => (c.piece ? `${c.name} (${c.piece.from === 0 ? 1 : 2} of 2)` : c.name)

export interface CarriedVariant {
  /** The parts as the planners read them: carried parts folded into a neighbour. */
  parts: CloningPart[]
  /** Per merged part, the indices in the user's list it is made of (host and carried parts), in order. A part carried half on each neighbour stands in both molecules. */
  members: number[][]
  /** Per merged part: whether the molecule ENDS inside a part of the list (its last member is the first piece of a split part), so that no junction after a part of the list lies at its end. */
  endsInsidePart: boolean[]
  /** Who carries whom, for the report: "RBS: GFP (left)". A split part is named twice, once per neighbour. */
  carriedBy: { part: string; host: string; side: 'left' | 'right' }[]
  /** What tells this way of carrying from another: the members and the cuts of the split parts. */
  key: string
}

/** A run of carried parts: their indices in the order of the circle, and the parts that stand before it and behind it (null where the run is at an end of the list and may not wrap). */
interface CarriedRun {
  idx: number[]
  leftHost: number | null
  rightHost: number | null
}

/**
 * One way to hand a run to its two hosts: the first `left` parts of the run go to the left host and the parts behind them to the right host; where `inside` is set, the part at
 * position `inside.at` of the run (a split part) is cut at `inside.p`: its first `p` bases go to the left host and the rest to the right host, and `left` is the number of parts before it.
 */
interface RunCut {
  left: number
  inside?: { at: number; p: number }
}

/**
 * Every way to fold the carried parts into neighbours, best guess first: a run of carried parts between two hosts is split at every
 * point (all to the right host first, then all to the left, then the splits); a run at the start of the list goes right, one at the end
 * goes left. A part in `split` (a part of more than `maxCarried` bases, carried half on each neighbour) is cut INSIDE: at every point `splitPoints` gives, the middle first. With `wrap` the
 * list is a circle: the runs at its two ends are one run round the origin (when both ends are carried), and a run at
 * an end may ride on the part on the other side of the origin as well; the folded list then starts at the first molecule, which is a rotation of
 * the list. A variant where one host would carry more than `maxCarried` bases is dropped. Empty when there is none.
 */
export function carriedVariants(parts: CloningPart[], carried: Set<string>, wrap = false, split: ReadonlySet<string> = new Set(), rules: CloningRules = DEFAULT_RULES): CarriedVariant[] | string {
  const n = parts.length
  const isCarried = parts.map((p) => carried.has(p.id))
  if (isCarried.every(Boolean)) return 'every part is too short to be amplified, so none can carry the others'
  if (isCarried.filter((c) => !c).length < 2) return 'only one part is long enough to be amplified, and a plan needs at least two'
  // runs of carried parts, in list order
  const runs: CarriedRun[] = []
  for (let i = 0; i < n; i++) {
    if (!isCarried[i]) continue
    const idx = [i]
    while (i + 1 < n && isCarried[i + 1]) idx.push(++i)
    runs.push({ idx, leftHost: idx[0] > 0 ? idx[0] - 1 : null, rightHost: idx[idx.length - 1] < n - 1 ? idx[idx.length - 1] + 1 : null })
  }
  if (wrap) {
    // round the origin: a run that ends the list and a run that starts it are one run, and an end of the list has the part on the other side of the origin as its host
    if (runs.length > 1 && isCarried[0] && isCarried[n - 1]) {
      const last = runs.pop()!
      runs[0] = { idx: [...last.idx, ...runs[0].idx], leftHost: last.leftHost, rightHost: runs[0].rightHost }
    }
    for (const r of runs) {
      r.leftHost = (r.idx[0] - 1 + n) % n
      r.rightHost = (r.idx[r.idx.length - 1] + 1) % n
    }
  }
  // per run, the cuts that are allowed: s of the m parts go to the left host (all to the right host first, then all to the left, then the cuts between parts), and, inside a part of `split`, every
  // cut point of splitPoints with the parts before it going left and the parts behind it going right
  const cutsOf = (r: CarriedRun): RunCut[] => {
    const m = r.idx.length
    const between: RunCut[] = [0, m, ...Array.from({ length: Math.max(0, m - 1) }, (_, k) => k + 1)].map((left) => ({ left }))
    const inside: RunCut[] = []
    if (r.leftHost !== null && r.rightHost !== null) {
      for (const [at, i] of r.idx.entries()) {
        if (!split.has(parts[i].id)) continue
        for (const p of splitPoints(lengthOf(parts[i]), rules)) inside.push({ left: at, inside: { at, p } })
      }
    }
    return [...between, ...inside].filter((c) => c.inside || ((c.left === 0 || r.leftHost !== null) && (c.left === m || r.rightHost !== null)))
  }
  const choices = runs.map(cutsOf)
  if (choices.some((c) => !c.length)) return 'a part at the end of the list has no neighbour to carry it'
  const out: CarriedVariant[] = []
  const pick: RunCut[] = []
  const walk = (k: number) => {
    if (out.length >= MAX_VARIANTS) return
    if (k === runs.length) {
      const v = buildVariant(parts, isCarried, runs, pick, rules)
      if (v) out.push(v)
      return
    }
    for (const c of choices[k]) {
      pick[k] = c
      walk(k + 1)
    }
  }
  walk(0)
  if (!out.length) return `the short parts are too long to be carried in a primer (more than ${rules.maxCarried} bases on one neighbour)`
  return out
}

/** Whether the list has a carried run at one of its ends, so that going round the origin (`wrap`) offers a host that list order does not. */
export const carriesAtAnEnd = (parts: CloningPart[], carried: Set<string>): boolean => parts.length > 1 && (carried.has(parts[0].id) || carried.has(parts[parts.length - 1].id))

/** The bases of part `i` that one host carries: all of it (`piece` absent), or the bases `from` up to `to` of it. */
interface CarriedStretch {
  i: number
  from: number
  to: number
  /** Only part of the part is carried here. */
  partial: boolean
}

function buildVariant(parts: CloningPart[], isCarried: boolean[], runs: CarriedRun[], cuts: RunCut[], rules: CloningRules): CarriedVariant | null {
  const n = parts.length
  const carriedBy: CarriedVariant['carriedBy'] = []
  // per host: the stretches of parts its primers carry in front of it and behind it
  const inFront = new Map<number, CarriedStretch[]>()
  const behind = new Map<number, CarriedStretch[]>()
  const give = (map: Map<number, CarriedStretch[]>, host: number, s: CarriedStretch) => map.set(host, [...(map.get(host) ?? []), s])
  for (const [k, r] of runs.entries()) {
    const cut = cuts[k]
    for (const [at, i] of r.idx.entries()) {
      const len = lengthOf(parts[i])
      const whole = { i, from: 0, to: len, partial: false }
      if (cut.inside && cut.inside.at === at) {
        // a part carried half on each neighbour: its first bases behind the left host, the rest in front of the right host
        give(behind, r.leftHost as number, { i, from: 0, to: cut.inside.p, partial: true })
        give(inFront, r.rightHost as number, { i, from: cut.inside.p, to: len, partial: true })
        carriedBy.push({ part: parts[i].name, host: parts[r.leftHost as number].name, side: 'right' })
        carriedBy.push({ part: parts[i].name, host: parts[r.rightHost as number].name, side: 'left' })
      } else if (at < cut.left) {
        give(behind, r.leftHost as number, whole)
        carriedBy.push({ part: parts[i].name, host: parts[r.leftHost as number].name, side: 'right' })
      } else {
        give(inFront, r.rightHost as number, whole)
        carriedBy.push({ part: parts[i].name, host: parts[r.rightHost as number].name, side: 'left' })
      }
    }
  }
  const carry = (stretches: CarriedStretch[] | undefined): CarriedPart[] =>
    (stretches ?? []).map((s) => {
      const bases = cleanBases(parts[s.i].sequence)
      return { id: parts[s.i].id, name: parts[s.i].name, sequence: bases.slice(s.from, s.to), ...(s.partial ? { piece: { from: s.from, whole: bases.length } } : {}) }
    })
  const total = (stretches: CarriedStretch[] | undefined) => (stretches ?? []).reduce((a, s) => a + (s.to - s.from), 0)
  const merged: CloningPart[] = []
  const members: number[][] = []
  const endsInsidePart: boolean[] = []
  for (let i = 0; i < n; i++) {
    if (isCarried[i]) continue
    // a part made another way is no host: its oligos or its duplex cannot carry a neighbour's bases
    if (parts[i].madeBy && (inFront.get(i)?.length || behind.get(i)?.length)) return null
    if (total(inFront.get(i)) > rules.maxCarried || total(behind.get(i)) > rules.maxCarried) return null
    merged.push({ ...parts[i], carriedLeft: carry(inFront.get(i)), carriedRight: carry(behind.get(i)) })
    members.push([...(inFront.get(i) ?? []).map((s) => s.i), i, ...(behind.get(i) ?? []).map((s) => s.i)])
    const last = behind.get(i)?.[behind.get(i)!.length - 1]
    endsInsidePart.push(!!last?.partial)
  }
  return { parts: merged, members, endsInsidePart, carriedBy, key: JSON.stringify([members, cuts.map((c) => c.inside?.p ?? null)]) }
}
