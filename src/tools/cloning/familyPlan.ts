// Plan a FAMILY of constructs together: a series in which one or two modules change from construct to construct and the others stay. Planned one by one, a part that stays gets a primer
// that carries the first bases of its changing neighbour as a 5' tail (Gibson: the overlap; Type IIS: the bases of the overhang window), and that primer is wrong for the next member and is ordered again.
// Planned as a family, the tail sits on the primer of the part that CHANGES, and the primers of the parts that stay are the same oligos in every member.
//
// What decides it. At a junction of two parts X and Y one primer carries the neighbour's bases (the one that READS the neighbour) and the other one reads nobody: it is the same oligo wherever its part
// stands. The first kind exists once per distinct pair (X, Y) whatever is chosen; what a choice changes is how many ends of parts have to be made as the second kind (the INDEPENDENT end). Every pair needs
// one of its two ends (X's reverse end, Y's forward end) to be the independent one, so the cheapest choice is a minimum vertex cover of the graph whose vertices are the ends and whose edges are the pairs; the
// graph is bipartite (reverse ends against forward ends), so the cover is exact (bipartiteVertexCover.ts). A part that stays next to four variants of a module is one vertex with four edges: it is the cover.
//   - Gibson: the overlap rides on the primer of one of the two amplicons (`Junction.overlapOn`); the other end is plain.
//   - Type IIS: the overhang is read from a window of bases near the junction. A window inside the LEFT part leaves the reverse primer of that part reading no neighbour (the forward primer of the right part
//     carries the window's bases); a window inside the RIGHT part does the same for the forward primer of the right part; a window across the junction makes both primers read the neighbour (never chosen here).
//
// What the cover leaves alone: an end whose plain oligo exists already costs nothing; an end that is the only one a junction allows or that the user chose is kept; on a tie the end the planner took when the
// member was planned alone wins. The numbers are always MEASURED on the finished plans (distinct oligo bases, as the numbering of oligos counts them), never taken from the cover, and a family choice that
// does not give fewer oligos than the members planned alone is not used. A member whose plan with the family choice does not exist keeps the plan it has alone.
import { cleanBases } from '../../util/dna'
import { circSlice, mod } from '../../util/circular'
import { minimumWeightVertexCover } from './bipartiteVertexCover'
import { planCloning, type PlanOptions } from './planCloning'
import { overhangsCompatible } from './typeIISWindows'
import { DEFAULT_RULES, type CloningPart, type CloningPlan, type PartSpan, type PlanFailure } from './cloningTypes'

export interface FamilyMember {
  /** What the member is called in the family. */
  name: string
  parts: CloningPart[]
  options: PlanOptions
}

export interface FamilyOligo {
  sequence: string
  /** The members (their places in the family) whose plan uses this oligo. */
  usedBy: number[]
  /** The oligo is one of the lab's tables (a plan took it as it is): it is not new and is not numbered. */
  existing: boolean
}

export interface FamilyMemberPlan {
  name: string
  /** The plan of the member: the one made with the choices of the family where `together`, else the one it has alone. */
  plan: CloningPlan | PlanFailure
  /** The plan the member has alone (kept to say what the family saves). */
  alone: CloningPlan | PlanFailure
  /** The plan was made with the choices of the family. */
  together: boolean
}

export interface FamilyPlan {
  members: FamilyMemberPlan[]
  /** Every distinct oligo of the family, by its bases. */
  oligos: FamilyOligo[]
  counts: {
    /** Distinct oligos when every member is planned alone. */
    alone: number
    /** Distinct oligos of the plans of the family. */
    family: number
    /** Oligos that every member with a plan uses. */
    sharedByAll: number
  }
  /** What the family could not do, member by member. */
  notes: string[]
}

type End = 'rev' | 'fwd'

/** One junction of one member as the family planner reads it. The INDEPENDENT end is the one whose primer reads no neighbour: the reverse primer of the part before the junction ('rev') or the forward primer of the part after it ('fwd'). */
interface Reading {
  member: number
  /** The junction after this part of the member's list (the key of every choice of a junction). */
  after: number
  revNode: string
  fwdNode: string
  /** The ends that may be the independent one here. */
  allowed: End[]
  /** The end the plan made independent when the member was planned alone (none where a Type IIS window lay across the junction). */
  alone?: End
  /** Type IIS: the overhangs a window of this junction can read inside the part that makes the end independent ('rev': inside the part before, 'fwd': inside the part after), best first. */
  windows?: Record<End, string[]>
}

interface Reader {
  readings: Reading[]
  /** The ends whose plain oligo exists already (the lab's tables). */
  existing: Set<string>
}

/** The same part in two members: the same bases amplified from the same template. */
const partKey = (p: CloningPart): string => `${cleanBases(p.sequence)}|${p.template ? `${cleanBases(p.template.sequence)}@${p.template.start}${p.template.circular ? 'c' : 'l'}` : 'self'}|${p.madeBy ?? ''}`

/** The oligos of the plans by their bases, with the members that use each. */
export function distinctOligos(plans: readonly (CloningPlan | PlanFailure)[]): Map<string, number[]> {
  const out = new Map<string, number[]>()
  plans.forEach((plan, i) => {
    if ('failed' in plan) return
    for (const p of plan.primers) {
      const key = cleanBases(p.sequence)
      const users = out.get(key) ?? []
      if (!users.includes(i)) users.push(i)
      out.set(key, users)
    }
  })
  return out
}

const lastMemberId = (s: PartSpan): string => s.members?.[s.members.length - 1]?.id ?? s.id

/**
 * The two ends of a junction, told so that the same end in two members has the same name. A molecule of the plan is a part with the short parts its primers carry, so the end of a molecule is told by
 * everything the molecule is made of: two members that carry another short part on the same part have different primers at that end.
 */
function endsOfJunctions(parts: CloningPart[], plan: CloningPlan) {
  const byId = new Map(parts.map((p) => [p.id, p]))
  const existing = new Set<string>()
  const node = (s: PartSpan, end: End): string => {
    const members = s.members ?? [{ id: s.id, name: s.name, start: s.start, length: s.length, carried: false }]
    const host = members.findIndex((m) => !m.carried)
    const key = `${members.map((m) => `${m.carried ? '~' : ''}${byId.has(m.id) ? partKey(byId.get(m.id)!) : m.name}${m.from !== undefined ? `#${m.from}/${m.whole}` : ''}`).join('+')}|${end}`
    const hostPart = byId.get(members[host]?.id ?? s.id)
    // an existing plain oligo is the primer of an end that carries nothing
    const carries = end === 'fwd' ? host > 0 : host < members.length - 1
    if (!carries && (end === 'fwd' ? hostPart?.plainForward : hostPart?.plainReverse)) existing.add(key)
    return key
  }
  /** The junction after part `after` of the list: the molecule before it and the one after it, or null where it lies inside a molecule. */
  const at = (after: number) => {
    const a = plan.parts.findIndex((s) => lastMemberId(s) === parts[after]?.id)
    if (a < 0) return null
    const right = plan.parts[(a + 1) % plan.parts.length]
    return { revNode: node(plan.parts[a], 'rev'), fwdNode: node(right, 'fwd'), right }
  }
  return { at, existing }
}

/** The junctions of a Gibson plan as readings. The amplicon that carries the overlap reads its neighbour; the other end of the junction is the independent one. */
function readGibson(member: number, parts: CloningPart[], plan: CloningPlan, own: Record<number, 'left' | 'right'> | undefined): Reader {
  const ends = endsOfJunctions(parts, plan)
  const independentOf = (on: 'left' | 'right'): End => (on === 'right' ? 'rev' : 'fwd')
  const readings: Reading[] = []
  for (const j of plan.junctions) {
    if (j.kind !== 'overlap' || j.afterPart === undefined || !j.overlapOn) continue
    const junction = ends.at(j.afterPart)
    if (!junction) continue
    readings.push({
      member,
      after: j.afterPart,
      revNode: junction.revNode,
      fwdNode: junction.fwdNode,
      allowed: own?.[j.afterPart] !== undefined ? [independentOf(j.overlapOn)] : (j.canBeOn ?? [j.overlapOn]).map(independentOf),
      alone: independentOf(j.overlapOn),
    })
  }
  return { readings, existing: ends.existing }
}

/**
 * The junctions of a Type IIS plan as readings. Every overhang the planner offers at a junction (`Junction.alternatives`) is told by where its window lies: inside the part before the junction (the reverse
 * primer of that part then reads no neighbour), inside the part after it (the forward primer of that part), or across it (both primers read a neighbour: no reading allows it). An overhang that can be read
 * at windows of two kinds is left out, because the planner would pick the window and not the family.
 */
function readTypeIIS(member: number, parts: CloningPart[], plan: CloningPlan, options: PlanOptions): Reader {
  const ends = endsOfJunctions(parts, plan)
  const reach = options.typeIIS?.rules?.overhangReach ?? DEFAULT_RULES.overhangReach
  const n = plan.target.length
  const own = options.typeIIS?.overhangs
  const readings: Reading[] = []
  for (const j of plan.junctions) {
    if (j.kind !== 'overhang' || j.afterPart === undefined || !j.alternatives?.length) continue
    const junction = ends.at(j.afterPart)
    if (!junction) continue
    const k = j.sequence.length
    const boundary = mod(junction.right.start, n)
    const kindOf = (d: number): 'rev' | 'fwd' | 'across' => (d + k <= 0 ? 'rev' : d >= 0 ? 'fwd' : 'across')
    const kindsOf = (seq: string): Set<string> => {
      const kinds = new Set<string>()
      for (let d = -(k + reach); d <= reach; d++) if (circSlice(plan.target, mod(boundary + d, n), k) === seq.toUpperCase()) kinds.add(kindOf(d))
      return kinds
    }
    const windows: Record<End, string[]> = { rev: [], fwd: [] }
    for (const alt of j.alternatives) {
      const kinds = kindsOf(alt)
      if (kinds.size === 1 && !kinds.has('across')) windows[[...kinds][0] as End].push(alt.toUpperCase())
    }
    // where the plan put its window (the end it made independent), counted as the planner counts it
    const relStart = mod(j.start - boundary + Math.floor(n / 2), n) - Math.floor(n / 2)
    const aloneKind = kindOf(relStart)
    const pinned = own?.[j.afterPart]?.toUpperCase()
    if (pinned) {
      // the user chose it: only that overhang, and only if it is read at windows of one kind
      const kinds = kindsOf(pinned)
      const end = kinds.size === 1 && !kinds.has('across') ? ([...kinds][0] as End) : null
      if (!end) continue
      windows.rev = end === 'rev' ? [pinned] : []
      windows.fwd = end === 'fwd' ? [pinned] : []
    }
    readings.push({
      member,
      after: j.afterPart,
      revNode: junction.revNode,
      fwdNode: junction.fwdNode,
      allowed: (['rev', 'fwd'] as End[]).filter((e) => windows[e].length > 0),
      alone: aloneKind === 'across' ? undefined : aloneKind,
      windows,
    })
  }
  return { readings, existing: ends.existing }
}

/**
 * The end that is independent at every junction, for the readings of all members: the cheapest choice that gives every pair of neighbouring parts one independent end. Returns the end per reading (by its
 * place in `readings`); a reading is missing where its pair allows no end in every member that has it (the members then keep the choice they had alone).
 */
function chooseIndependentEnds(readings: readonly Reading[], existing: ReadonlySet<string>): Map<number, End> {
  // one edge per distinct pair; the ends a pair allows are those every member that has it allows
  const pairs = new Map<string, { rev: string; fwd: string; allowed: End[]; readings: number[] }>()
  readings.forEach((r, i) => {
    const key = `${r.revNode}\u0000${r.fwdNode}`
    const pair = pairs.get(key)
    if (!pair) pairs.set(key, { rev: r.revNode, fwd: r.fwdNode, allowed: [...r.allowed], readings: [i] })
    else {
      pair.allowed = pair.allowed.filter((e) => r.allowed.includes(e))
      pair.readings.push(i)
    }
  })
  const usable = [...pairs.values()].filter((p) => p.allowed.length > 0)
  // an end costs one oligo unless it exists already or the junction allows no other end; of equal covers the one that agrees with the plans made alone wins (a cost smaller than any single oligo)
  const unit = readings.length + 1
  const forced = new Set<string>()
  const disagree = new Map<string, number>()
  for (const p of usable) {
    if (p.allowed.length === 1) forced.add(p.allowed[0] === 'rev' ? p.rev : p.fwd)
    for (const i of p.readings) {
      const alone = readings[i].alone
      if (!alone) continue
      const against = alone === 'rev' ? p.fwd : p.rev
      disagree.set(against, (disagree.get(against) ?? 0) + 1)
    }
  }
  const weight = (id: string) => (forced.has(id) ? 0 : (existing.has(id) ? 0 : unit) + (disagree.get(id) ?? 0))
  const left = new Map<string, number>()
  const right = new Map<string, number>()
  for (const p of usable) {
    left.set(p.rev, weight(p.rev))
    right.set(p.fwd, weight(p.fwd))
  }
  const cover = minimumWeightVertexCover({ left, right, edges: usable.map((p) => [p.rev, p.fwd] as [string, string]) })
  const chosen = new Map<number, End>()
  for (const p of usable) {
    const rev = cover.left.has(p.rev) && p.allowed.includes('rev')
    const fwd = cover.right.has(p.fwd) && p.allowed.includes('fwd')
    for (const i of p.readings) {
      // both ends are independent somewhere: this junction keeps the end it had alone where that is allowed
      const alone = readings[i].alone
      const end: End | undefined = rev && fwd ? (alone && p.allowed.includes(alone) ? alone : 'rev') : rev ? 'rev' : fwd ? 'fwd' : undefined
      if (end) chosen.set(i, end)
    }
  }
  return chosen
}

/** Type IIS: per independent end, the readings that use it and the overhangs every one of them can read (best first: the lowest summed place in the lists of the members). */
function commonWindows(readings: readonly Reading[], chosen: ReadonlyMap<number, End>): { end: End; readings: number[]; windows: string[] }[] {
  const users = new Map<string, { end: End; readings: number[] }>()
  readings.forEach((r, i) => {
    const end = chosen.get(i)
    if (!end) return
    const node = end === 'rev' ? r.revNode : r.fwdNode
    const user = users.get(node) ?? { end, readings: [] }
    user.readings.push(i)
    users.set(node, user)
  })
  return [...users.values()].map((user) => {
    const lists = user.readings.map((i) => readings[i].windows?.[user.end] ?? [])
    const place = (w: string) => lists.reduce((sum, l) => sum + l.indexOf(w), 0)
    return { ...user, windows: lists[0].filter((w) => lists.every((l) => l.includes(w))).sort((a, b) => place(a) - place(b)) }
  })
}

/** The most window sets of the search that are looked at, and the most windows it tries, before it gives up. */
const MOST_WINDOW_SETS = 40
const MOST_WINDOW_TRIES = 50_000

/**
 * Type IIS: one overhang for every independent end, as complete sets, best first. The overhangs of the junctions of one reaction have to be told apart (`overhangsCompatible`, the rule the planner
 * applies to the junctions of a tube), so two independent ends that stand in one member's reaction take overhangs that are compatible; the planner then has only the plans of the members left to refuse.
 * Each set gives the overhang per reading.
 */
function* windowSets(readings: readonly Reading[], chosen: ReadonlyMap<number, End>, distance: number): Generator<Map<number, string>> {
  const ends = commonWindows(readings, chosen)
  const members = ends.map((e) => new Set(e.readings.map((i) => readings[i].member)))
  const sameReaction = (a: number, b: number) => [...members[a]].some((m) => members[b].has(m))
  const picked: string[] = []
  let tries = 0
  function* walk(k: number): Generator<string[]> {
    if (k === ends.length) {
      yield picked.slice()
      return
    }
    for (const w of ends[k].windows) {
      if (++tries > MOST_WINDOW_TRIES) return
      if (picked.some((p, j) => sameReaction(j, k) && !overhangsCompatible(p, w, distance))) continue
      picked.push(w)
      yield* walk(k + 1)
      picked.pop()
    }
  }
  for (const set of walk(0)) {
    const out = new Map<number, string>()
    ends.forEach((e, k) => e.readings.forEach((i) => out.set(i, set[k])))
    yield out
  }
}

const withOverlapSides = (options: PlanOptions, sides: Record<number, 'left' | 'right'>): PlanOptions => ({ ...options, gibson: { ...options.gibson, overlapOn: sides } })
const withOverhangs = (options: PlanOptions, overhangs: Record<number, string>): PlanOptions => ({ ...options, typeIIS: { ...options.typeIIS, overhangs } })

/**
 * Plan the members as one family. Every member is planned alone first; the members of one chemistry (Gibson, Type IIS) that have a plan are then planned again with the choices made for the whole family
 * (the side of every overlap, the window of every overhang), and the family choice is kept only where it gives fewer distinct oligos than the members alone. The hybrid plan is not part of a family yet.
 */
export function planFamily(members: readonly FamilyMember[]): FamilyPlan {
  const alone = members.map((m) => planCloning(m.parts, m.options))
  const notes: string[] = []
  const plans: (CloningPlan | PlanFailure)[] = [...alone]
  const together = new Set<number>()
  const ofKind = (kind: 'gibson' | 'typeIIS') => members.map((_, i) => i).filter((i) => members[i].options.chemistry === kind && !('failed' in alone[i]))
  const refuse = (i: number, reason: string) => notes.push(`${members[i].name}: planned alone, the choice of the family could not be kept (${reason})`)

  const gibson = ofKind('gibson')
  if (gibson.length >= 2) {
    const readers = gibson.map((i) => readGibson(i, members[i].parts, alone[i] as CloningPlan, members[i].options.gibson?.overlapOn))
    const readings = readers.flatMap((r) => r.readings)
    const chosen = chooseIndependentEnds(readings, new Set(readers.flatMap((r) => [...r.existing])))
    const sides = new Map<number, Record<number, 'left' | 'right'>>()
    readings.forEach((r, k) => {
      const end = chosen.get(k)
      if (end) sides.set(r.member, { ...sides.get(r.member), [r.after]: end === 'rev' ? 'right' : 'left' })
    })
    for (const i of gibson) {
      const planned = planCloning(members[i].parts, withOverlapSides(members[i].options, { ...sides.get(i), ...members[i].options.gibson?.overlapOn }))
      if ('failed' in planned) refuse(i, planned.reason)
      else {
        plans[i] = planned
        together.add(i)
      }
    }
  }

  const iis = ofKind('typeIIS')
  if (iis.length >= 2) {
    const readers = iis.map((i) => readTypeIIS(i, members[i].parts, alone[i] as CloningPlan, members[i].options))
    const readings = readers.flatMap((r) => r.readings)
    const distance = members[iis[0]].options.typeIIS?.rules?.overhangDistance ?? DEFAULT_RULES.overhangDistance
    // An independent end that no overhang can serve (the junctions that share it have no overhang in common) is not offered again: the cover is made once more without it.
    const unservable = new Set<string>()
    let chosen = new Map<number, End>()
    for (let round = 0; round < 5; round++) {
      const offered = readings.map((r) => ({ ...r, allowed: r.allowed.filter((e) => !unservable.has(e === 'rev' ? r.revNode : r.fwdNode)) }))
      chosen = chooseIndependentEnds(offered, new Set())
      const lacking = commonWindows(readings, chosen).filter((e) => !e.windows.length)
      if (!lacking.length) break
      for (const e of lacking) for (const i of e.readings) unservable.add(e.end === 'rev' ? readings[i].revNode : readings[i].fwdNode)
    }
    // Every complete set of overhangs is planned until the members all have a plan (the planner refuses what it cannot make: a primer that has no annealing part, a window that
    // reads twice); of the sets looked at, the one with the fewest members without a plan is kept.
    let best: { planned: Map<number, CloningPlan>; failed: Map<number, string> } | null = null
    let looked = 0
    for (const set of windowSets(readings, chosen, distance)) {
      const pins = new Map<number, Record<number, string>>()
      readings.forEach((r, k) => {
        const w = set.get(k)
        if (w) pins.set(r.member, { ...pins.get(r.member), [r.after]: w })
      })
      const planned = new Map<number, CloningPlan>()
      const failed = new Map<number, string>()
      for (const i of iis) {
        const result = planCloning(members[i].parts, withOverhangs(members[i].options, { ...pins.get(i), ...members[i].options.typeIIS?.overhangs }))
        if ('failed' in result) failed.set(i, `${result.reason}${result.details.length ? `: ${result.details.slice(0, 3).join('; ')}` : ''}`)
        else planned.set(i, result)
      }
      if (!best || failed.size < best.failed.size) best = { planned, failed }
      if (!failed.size || ++looked >= MOST_WINDOW_SETS) break
    }
    if (best) {
      for (const [i, plan] of best.planned) {
        plans[i] = plan
        together.add(i)
      }
      for (const [i, reason] of best.failed) refuse(i, reason)
    } else for (const i of iis) refuse(i, 'no overhangs that every member can read and that can be told apart')
  }

  // a choice that does not save oligos is not used
  if (together.size && distinctOligos(plans).size > distinctOligos(alone).size) {
    for (const i of together) plans[i] = alone[i]
    together.clear()
    notes.push('the choice of the family gave no fewer oligos than the members have alone: every member keeps its own plan')
  }
  const used = distinctOligos(plans)
  const existingBases = new Set(plans.flatMap((p) => ('failed' in p ? [] : p.primers.filter((x) => x.existing).map((x) => cleanBases(x.sequence)))))
  const withPlan = plans.filter((p) => !('failed' in p)).length
  return {
    members: members.map((m, i) => ({ name: m.name, plan: plans[i], alone: alone[i], together: together.has(i) })),
    oligos: [...used].map(([sequence, usedBy]) => ({ sequence, usedBy, existing: existingBases.has(sequence) })),
    counts: { alone: distinctOligos(alone).size, family: used.size, sharedByAll: [...used.values()].filter((u) => u.length === withPlan).length },
    notes,
  }
}
