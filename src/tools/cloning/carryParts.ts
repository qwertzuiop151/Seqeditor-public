// Short parts (an RBS, a linker, a tag, a spacer) cannot be amplified by PCR: a product of 30 bp has no room for two annealing parts, and
// an AT-rich 40 bp stretch has no annealing part that satisfies the lab's G/C rules. The bench answer is to put such a part on the 5'
// tail of a neighbour's primer, so that the neighbour's PCR product carries it. This file decides which parts are carried and by which
// neighbour; the planners then see the carried part as a part of the neighbour's molecule (CloningPart.carriedLeft / carriedRight) and
// design the tail, the junction and the simulation as for any other molecule.
//
//   - a part shorter than two annealing parts plus a margin (`minAmplifiableLength`) is carried;
//   - when no plan exists, a part up to `MAX_CARRIED` bases whose ends take no primer (`canTakePrimers`) is carried as well;
//   - the host is a neighbour in list order (the first part goes to the part after it, the last to the part before it, so that the construct
//     starts where the list does), every way to split a run of carried parts between its two neighbours is tried, and the plan with fewest
//     problems and shortest oligos wins;
//   - a circle has no first part: where no plan exists that way (the short parts at the start of the list together are more than one primer
//     tail can hold, and the same circle written from another part plans), the runs at the two ends of the list are one run ROUND THE ORIGIN,
//     whose parts may ride on the part before it too (`wrap`: the plan then starts at the first molecule, a rotation of the list's circle).
import { cleanBases } from '../../util/dna'
import { forwardAnnealing, plainTpl, reverseAnnealing, type Tpl } from './primerDesign'
import { DEFAULT_RULES, type CarriedPart, type CloningPart, type CloningRules } from './cloningTypes'

/** The longest part a primer tail carries: an oligo is 120 nt at most, and the tail shares it with the annealing part, the clamp and the site. */
export const MAX_CARRIED = 70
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

/** The ids of the parts too short to be amplified. */
export function tooShortToAmplify(parts: CloningPart[], rules: CloningRules = DEFAULT_RULES): Set<string> {
  return new Set(parts.filter((p) => lengthOf(p) < minAmplifiableLength(rules)).map((p) => p.id))
}

/** The parts that were long enough but whose ends take no primer, and that a tail can carry. */
export function unprimableButCarriable(parts: CloningPart[], already: Set<string>, rules: CloningRules = DEFAULT_RULES): Set<string> {
  return new Set(parts.filter((p) => !already.has(p.id) && lengthOf(p) <= MAX_CARRIED && !canTakePrimers(p, rules)).map((p) => p.id))
}

export interface CarriedVariant {
  /** The parts as the planners read them: carried parts folded into a neighbour. */
  parts: CloningPart[]
  /** Per merged part, the indices in the user's list it is made of (host and carried parts), in order. */
  members: number[][]
  /** Who carries whom, for the report: "RBS: GFP (left)". */
  carriedBy: { part: string; host: string; side: 'left' | 'right' }[]
}

/** A run of carried parts: their indices in the order of the circle, and the parts that stand before it and behind it (null where the run is at an end of the list and may not wrap). */
interface CarriedRun {
  idx: number[]
  leftHost: number | null
  rightHost: number | null
}

/**
 * Every way to fold the carried parts into neighbours, best guess first: a run of carried parts between two hosts is split at every
 * point (all to the right host first, then all to the left, then the splits); a run at the start of the list goes right, one at the end
 * goes left. With `wrap` the list is a circle: the runs at its two ends are one run round the origin (when both ends are carried), and a run at
 * an end may ride on the part on the other side of the origin as well; the folded list then starts at the first molecule, which is a rotation of
 * the list. A variant where one host would carry more than MAX_CARRIED bases is dropped. Empty when there is none.
 */
export function carriedVariants(parts: CloningPart[], carried: Set<string>, wrap = false): CarriedVariant[] | string {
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
  // per run, the split points that are allowed: s of the m parts go to the left host
  const splitsOf = (r: CarriedRun): number[] => {
    const m = r.idx.length
    const all = [0, m, ...Array.from({ length: Math.max(0, m - 1) }, (_, k) => k + 1)]
    return all.filter((s) => (s === 0 || r.leftHost !== null) && (s === m || r.rightHost !== null))
  }
  const choices = runs.map(splitsOf)
  if (choices.some((c) => !c.length)) return 'a part at the end of the list has no neighbour to carry it'
  const out: CarriedVariant[] = []
  const pick: number[] = []
  const walk = (k: number) => {
    if (out.length >= MAX_VARIANTS) return
    if (k === runs.length) {
      const v = buildVariant(parts, isCarried, runs, pick)
      if (v) out.push(v)
      return
    }
    for (const s of choices[k]) {
      pick[k] = s
      walk(k + 1)
    }
  }
  walk(0)
  if (!out.length) return `the short parts are too long to be carried in a primer (more than ${MAX_CARRIED} bases on one neighbour)`
  return out
}

/** Whether the list has a carried run at one of its ends, so that going round the origin (`wrap`) offers a host that list order does not. */
export const carriesAtAnEnd = (parts: CloningPart[], carried: Set<string>): boolean => parts.length > 1 && (carried.has(parts[0].id) || carried.has(parts[parts.length - 1].id))

function buildVariant(parts: CloningPart[], isCarried: boolean[], runs: CarriedRun[], splits: number[]): CarriedVariant | null {
  const n = parts.length
  const carriedBy: CarriedVariant['carriedBy'] = []
  // per host: the list indices of the parts its primers carry in front of it and behind it
  const inFront = new Map<number, number[]>()
  const behind = new Map<number, number[]>()
  for (const [k, r] of runs.entries()) {
    for (const [at, i] of r.idx.entries()) {
      if (at < splits[k]) {
        const host = r.leftHost as number
        behind.set(host, [...(behind.get(host) ?? []), i])
        carriedBy.push({ part: parts[i].name, host: parts[host].name, side: 'right' })
      } else {
        const host = r.rightHost as number
        inFront.set(host, [...(inFront.get(host) ?? []), i])
        carriedBy.push({ part: parts[i].name, host: parts[host].name, side: 'left' })
      }
    }
  }
  const carry = (idx: number[] | undefined): CarriedPart[] => (idx ?? []).map((i) => ({ id: parts[i].id, name: parts[i].name, sequence: cleanBases(parts[i].sequence) }))
  const total = (idx: number[] | undefined) => carry(idx).reduce((a, c) => a + c.sequence.length, 0)
  const merged: CloningPart[] = []
  const members: number[][] = []
  for (let i = 0; i < n; i++) {
    if (isCarried[i]) continue
    if (total(inFront.get(i)) > MAX_CARRIED || total(behind.get(i)) > MAX_CARRIED) return null
    merged.push({ ...parts[i], carriedLeft: carry(inFront.get(i)), carriedRight: carry(behind.get(i)) })
    members.push([...(inFront.get(i) ?? []), i, ...(behind.get(i) ?? [])])
  }
  return { parts: merged, members, carriedBy }
}
