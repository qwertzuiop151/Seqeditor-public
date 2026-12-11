// `plan-cloning` and `plan-family`: the Custom cloning planners (Type IIS, Gibson, both) on one construct or on a family of related constructs sharing constant parts. A part is a feature or a
// range of a construct, made into a part by the function the "Add to Custom cloning" action calls, and planned by `planCloning` / `planFamily`; the answer is the plan the window shows.
import { BadRequestError, NoResultError, type HeadlessOperation, type Shape } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, loadConstruct, textOfFile, type ConstructRef } from './headlessConstructModel'
import type { CloningPlan } from '../tools/cloning/cloningTypes'
import type { PlanOptions } from '../tools/cloning/planCloning'

interface PartRequest {
  name: string
  map?: string
  construct?: ConstructRef
  feature?: string
  type?: string
  range?: number[]
  reversed?: boolean
  template?: 'map' | 'self'
  madeBy?: 'annealed' | 'overlap'
}

interface PlanRequest {
  chemistry: 'typeIIS' | 'gibson' | 'hybrid'
  parts: PartRequest[]
  stages?: 'auto' | 'single' | 'two-step' | 'one-pot'
  enzymes?: string[]
  overhangs?: { after: string; sequence: string }[]
  junctionEnzymes?: { after: string; enzyme: string }[]
  existingOligos?: string
  existingOligosText?: string
  rules?: Record<string, number | boolean>
  withSequence?: boolean
}

const PRIMER_SHAPE: Shape = {
  name: 'string',
  sequence: 'string',
  length: 'integer',
  direction: 'enum:forward,reverse',
  tail: 'string',
  annealing: 'string',
  runsOn: 'string',
  stage: 'integer',
  purpose: 'string',
  'enzyme?': 'string',
  annealingGc: 'integer',
  clampGc: 'integer',
  tm: 'number|null',
  'warning?': 'string',
  existing: 'boolean',
  'carried?': 'integer',
  'presents?': 'integer',
  'madeFor?': 'enum:annealed,overlap',
  annealingSitesOnConstruct: [{ start: 'integer', end: 'integer', strand: 'enum:+,-' }],
}

const JUNCTION_SHAPE: Shape = {
  index: 'integer',
  'afterPart?': 'integer',
  leftPart: 'string',
  rightPart: 'string',
  kind: 'enum:overhang,overlap',
  sequence: 'string',
  'enzyme?': 'string',
  stage: 'integer',
  start: 'integer',
  gc: 'number',
  where: 'string',
  'alternatives?': ['string'],
}

const PART_REQUEST_SHAPE: Shape = {
  name: 'string',
  'map?': 'string',
  'construct?': CONSTRUCT_REF_SHAPE,
  'feature?': 'string',
  'type?': 'string',
  'range?': ['integer'],
  'reversed?': 'boolean',
  'template?': 'enum:map,self',
  'madeBy?': 'enum:annealed,overlap',
}

const PLAN_RESPONSE_SHAPE: Shape = {
  status: 'enum:clean,plan-with-problems',
  chemistry: 'enum:typeIIS,gibson,hybrid',
  targetLength: 'integer',
  parts: [{ index: 'integer', name: 'string', start: 'integer', length: 'integer', source: 'string' }],
  junctions: [JUNCTION_SHAPE],
  primers: [PRIMER_SHAPE],
  pcrs: [{ name: 'string', tube: 'string', stage: 'integer', primers: ['string'], runsOn: 'string', productLength: 'integer', 'enzyme?': 'string', 'made?': 'enum:annealed' }],
  stages: [{ stage: 'integer', reactions: [{ name: 'string', text: 'string' }] }],
  enzymes: [{ enzyme: 'string', sitesPerPart: ['integer'], sitesInConstruct: 'integer', cleanEverywhere: 'boolean' }],
  made: [{ id: 'string', name: 'string', mode: 'enum:annealed,overlap', oligos: ['integer'] }],
  verification: { circleEqualsTarget: 'boolean', productLength: 'integer|null', problems: ['string'], sitesInProduct: { '*': 'integer' } },
  warnings: ['string'],
  rulesUsed: { '*': 'number|boolean' },
  existingOligos: 'string|null',
  notChecked: ['string'],
  elapsedMs: 'integer',
  'targetSequence?': 'string',
}

const NOT_CHECKED_NOTES = [
  "hairpins, dimers and 3' complementarity between primers (no fold is run)",
  "priming through a mismatch (a primer binds only where its 3' 12 nt match exactly)",
  'binding to any molecule outside the plan (a genome, another plasmid in the tube)',
  'methylation (no dam/dcm handling), enzyme efficiency, ligation fidelity of the overhang set',
  'whether a long amplicon amplifies',
]

/** Builds the planner inputs, options and oligo list for one construct request (shared by `plan-cloning` and `plan-family`). */
async function preparePlanInputs(req: PlanRequest, sources: Map<string, Awaited<ReturnType<typeof loadConstruct>>>, prefix = '') {
  const label = (what: string) => (prefix ? `${prefix}: ${what}` : what)
  if (req.parts.length < 2) throw new BadRequestError(label('"parts" needs at least two parts'))
  const names = req.parts.map((p) => p.name)
  if (new Set(names).size !== names.length) throw new BadRequestError(label('part names must differ from each other'))
  const { partOfSequenceData } = await import('../tools/cloning/addToAssembly')
  const { replaceAssemblyParts, reversedPart } = await import('../tools/cloning/assemblyParts')
  const { planInputOf, pinsByIndex } = await import('../tools/cloning/cloningViewModel')
  const { DEFAULT_RULES } = await import('../tools/cloning/cloningTypes')
  const { parsePrimers } = await import('../tools/pcr/parsePrimers')

  const inputs = []
  for (const [i, spec] of req.parts.entries()) {
    if ((spec.map === undefined) === (spec.construct === undefined)) throw new BadRequestError(label(`parts[${i}] "${spec.name}": give exactly one of "map" and "construct"`))
    const ref: ConstructRef = spec.map !== undefined ? { file: spec.map } : (spec.construct as ConstructRef)
    const key = JSON.stringify(ref)
    let src = sources.get(key)
    if (!src) sources.set(key, (src = await loadConstruct(ref, label(`parts[${i}]`))))
    const n = src.sequence.length
    let start: number
    let end: number
    if (spec.feature !== undefined) {
      const { asOveArray } = await import('../ove/collections')
      const all = [...asOveArray<{ name?: string; type?: string; start: number; end: number }>(src.sequenceData.features), ...asOveArray<{ name?: string; type?: string; start: number; end: number }>(src.sequenceData.primers)]
      const hits = all.filter((f) => f.name === spec.feature && (!spec.type || f.type === spec.type))
      if (hits.length !== 1) throw new BadRequestError(label(`part "${spec.name}": ${hits.length} annotations of ${spec.map ?? 'the construct'} are named "${spec.feature}" (exactly one is needed; add "type" or use "range")`))
      ;({ start, end } = hits[0])
    } else if (spec.range && spec.range.length === 2) {
      start = spec.range[0] - 1
      end = spec.range[1] - 1
      if (start < 0 || end < 0 || start >= n || end >= n) throw new BadRequestError(label(`part "${spec.name}": the range ${spec.range.join('..')} lies outside the construct (1..${n})`))
      if (end < start && !src.circular) throw new BadRequestError(label(`part "${spec.name}": the range crosses the origin but the construct is linear`))
    } else throw new BadRequestError(label(`part "${spec.name}": give "feature" or "range" ([first, last])`))
    const taken = partOfSequenceData(src.sequenceData, src.name, { start, end, name: spec.name })
    if (!taken) throw new BadRequestError(label(`part "${spec.name}" holds no base`))
    inputs.push({ ...taken.input, name: spec.name })
  }
  const made = replaceAssemblyParts(inputs, '', false)
  const parts = made.map((p, i) => {
    const spec = req.parts[i]
    let part = spec.reversed ? reversedPart(p) : p
    if (spec.template === 'self') part = { ...part, template: undefined }
    if (spec.madeBy) part = { ...part, madeBy: spec.madeBy }
    return part
  })

  let oligoText = req.existingOligosText ?? ''
  if (req.existingOligos) oligoText += '\n' + textOfFile(req.existingOligos)
  const oligos = oligoText.trim() ? parsePrimers(oligoText).filter((o) => /^[ACGTacgt]+$/.test(o.sequence)).map((o) => ({ name: o.name, sequence: o.sequence.toUpperCase() })) : []
  const planInput = planInputOf(parts, oligos)

  const indexOf = (who: string): string => {
    const at = made.findIndex((p) => p.name === who)
    if (at < 0) throw new BadRequestError(label(`"${who}" is not the name of a part of this request`))
    return made[at].id
  }
  const byId = (list: { after: string; value: string }[]) => Object.fromEntries(list.map((o) => [indexOf(o.after), o.value]))
  const overhangs = pinsByIndex(parts, byId((req.overhangs ?? []).map((o) => ({ after: o.after, value: o.sequence.toUpperCase() }))))
  const junctionEnzymes = pinsByIndex(parts, byId((req.junctionEnzymes ?? []).map((o) => ({ after: o.after, value: o.enzyme }))))
  const rules = { ...req.rules }
  const unknownRules = Object.keys(rules).filter((k) => !(k in DEFAULT_RULES))
  if (unknownRules.length) throw new BadRequestError(label(`"rules" names no rule of the planners: ${unknownRules.join(', ')}; the rules are ${Object.keys(DEFAULT_RULES).join(', ')}`))
  const stages = req.stages ?? 'auto'
  const options: PlanOptions = {
    chemistry: req.chemistry,
    typeIIS: { rules, stages, enzymes: req.enzymes, candidates: req.enzymes === undefined, overhangs, junctionEnzymes: stages === 'one-pot' ? junctionEnzymes : undefined },
    gibson: { rules, stages: stages === 'one-pot' ? ('auto' as const) : stages },
    hybrid: { rules, enzymes: req.enzymes, overhangs },
  }
  return { planInput, options, oligos, rulesUsed: { ...DEFAULT_RULES, ...rules } }
}

/** Formats a finished CloningPlan in the contract's response shape (shared by `plan-cloning` and `plan-family`). */
async function formatCloningPlan(plan: CloningPlan, req: PlanRequest, oligoCount: number, rulesUsed: Record<string, number | boolean>, elapsedMs: number) {
  const { revComp } = await import('../util/dna')
  const { mod } = await import('../util/circular')
  const target = plan.target
  const TL = target.length
  const circ = target + target.slice(0, 80)
  const sitesOf = (s: string) => {
    const out: { start: number; end: number; strand: '+' | '-' }[] = []
    for (const [seq, strand] of [[s, '+'], [revComp(s), '-']] as const) {
      for (let i = circ.indexOf(seq); i !== -1 && i < TL; i = circ.indexOf(seq, i + 1)) out.push({ start: i + 1, end: mod(i + s.length - 1, TL) + 1, strand })
      if (revComp(s) === s) break
    }
    return out
  }
  const sourceOf = (i: number) => {
    const spec = req.parts[i]
    const what = spec.feature !== undefined ? `"${spec.feature}"` : `${spec.range?.[0]}..${spec.range?.[1]}`
    return `${spec.map ?? 'construct'} ${what}${spec.reversed ? ' (reversed)' : ''}`
  }
  const ok = plan.verification.circleEqualsTarget && plan.verification.problems.length === 0
  return {
    status: ok ? ('clean' as const) : ('plan-with-problems' as const),
    chemistry: plan.chemistry,
    targetLength: TL,
    parts: plan.parts.map((s, i) => ({ index: i, name: s.name, start: s.start + 1, length: s.length, source: sourceOf(i) })),
    junctions: plan.junctions.map((j) => ({
      index: j.index,
      ...(j.afterPart !== undefined ? { afterPart: j.afterPart } : {}),
      leftPart: j.leftPart,
      rightPart: j.rightPart,
      kind: j.kind,
      sequence: j.sequence,
      ...(j.enzyme ? { enzyme: j.enzyme } : {}),
      stage: j.stage,
      start: j.start + 1,
      gc: j.gc,
      where: j.where,
      ...(j.alternatives ? { alternatives: j.alternatives } : {}),
    })),
    primers: plan.primers.map((p) => ({
      name: p.name,
      sequence: p.sequence,
      length: p.sequence.length,
      direction: p.direction,
      tail: p.tail,
      annealing: p.annealing,
      runsOn: p.template,
      stage: p.stage,
      purpose: p.purpose,
      ...(p.enzyme ? { enzyme: p.enzyme } : {}),
      annealingGc: p.annealingGc,
      clampGc: p.clampGc,
      tm: p.tm,
      ...(p.warning ? { warning: p.warning } : {}),
      existing: !!p.existing,
      ...(p.carried !== undefined ? { carried: p.carried } : {}),
      ...(p.presents !== undefined ? { presents: p.presents } : {}),
      ...(p.madeFor ? { madeFor: p.madeFor } : {}),
      annealingSitesOnConstruct: sitesOf(p.annealing),
    })),
    pcrs: plan.amplicons.map((a) => ({ name: a.name, tube: a.tube, stage: a.stage, primers: [...a.primers], runsOn: a.template, productLength: a.length, ...(a.enzyme ? { enzyme: a.enzyme } : {}), ...(a.made ? { made: a.made } : {}) })),
    stages: plan.stages,
    enzymes: plan.enzymes,
    made: plan.made ?? [],
    verification: plan.verification,
    warnings: plan.warnings,
    rulesUsed,
    existingOligos: oligoCount ? `${oligoCount} oligos offered to the planner; ${plan.primers.filter((p) => p.existing).map((p) => p.name).join(', ') || 'none was used'}` : null,
    notChecked: NOT_CHECKED_NOTES,
    elapsedMs,
    ...(req.withSequence ? { targetSequence: target } : {}),
  }
}

export const planCloningOperation: HeadlessOperation = {
  name: 'plan-cloning',
  summary: 'Plans the cloning of parts cut from constructs (Type IIS, Gibson or both): the oligos, the junctions, the reaction steps and a simulation of every reaction against the intended construct.',
  stable: true,
  request: {
    chemistry: 'enum:typeIIS,gibson,hybrid',
    parts: [PART_REQUEST_SHAPE],
    'stages?': 'enum:auto,single,two-step,one-pot',
    'enzymes?': ['string'],
    'overhangs?': [{ after: 'string', sequence: 'string' }],
    'junctionEnzymes?': [{ after: 'string', enzyme: 'string' }],
    'existingOligos?': 'string',
    'existingOligosText?': 'string',
    'rules?': { '*': 'number|boolean' },
    'withSequence?': 'boolean',
  },
  response: PLAN_RESPONSE_SHAPE,
  example: {
    chemistry: 'gibson',
    parts: [
      { name: 'A', map: 'src/fixtures/headless/synthetic-source-1.gb', feature: 'part 1' },
      { name: 'B', map: 'src/fixtures/headless/synthetic-source-2.gb', feature: 'part 2' },
      { name: 'C', map: 'src/fixtures/headless/synthetic-source-3.gb', feature: 'part 3' },
    ],
  },
  notes: [
    'A part is a stretch of a construct, named by "feature" (the exact name of one annotation; "type" tells two apart) or by "range" ([first, last], 1-based, inclusive, across the origin of a ring when last is below first). The construct is "map" (a path) or "construct" (any form of a construct request). The parts form a circle in the order given.',
    '"template": "map" (default) runs the PCRs on the whole source construct, as the window does, so a primer is checked against every site of the source; "self" runs them on the stretch alone. "reversed" takes the part in the opposite direction. "madeBy" makes a part from annealed oligos or by overlap extension (where the planner allows it).',
    '"stages": "auto" (default) tries one reaction and then arcs; "single" and "two-step" force one; "one-pot" puts all chosen enzymes in one tube (Type IIS). "enzymes": the Type IIS enzymes to use or to choose from, in order of preference; without it the planner chooses. "overhangs": a pinned overhang at the junction behind the named part; "junctionEnzymes": the enzyme that cuts that junction (one pot).',
    '"existingOligos" is a path, "existingOligosText" the text of a FASTA or tab-separated list of oligos already in hand: the planner uses them as primers where they anneal exactly once at a part end.',
    '"rules" sets any rule of the planner by its name (maxPrimerLen, minAnnealLen, minAnnealGc, clampGc, relaxedOffTargetRun, ...); "rulesUsed" in the answer lists every rule in force.',
    'A plan comes back as ok with "status": "clean" (the simulation rebuilds the construct and finds no problem) or "plan-with-problems" (a plan exists; "verification.problems" names what the simulation found). Read "status" before relying on a plan. No plan at all is an error of kind "no-plan" with the reason and its details.',
    '"junctions[].start" and "parts[].start" are 1-based positions in the intended construct. "primers[].tm" is the melting temperature in degrees Celsius where a PCR primer has one; no design decision reads it.',
    '"notChecked" lists what the simulation does not examine (hairpins and dimers, priming through a mismatch, binding outside the plan, methylation, ligation fidelity, whether a long amplicon amplifies).',
  ],
  async run(req: PlanRequest) {
    const { planCloning } = await import('../tools/cloning/planCloning')
    const { isFailure } = await import('../tools/cloning/cloningTypes')
    const sources = new Map<string, Awaited<ReturnType<typeof loadConstruct>>>()
    const { planInput, options, oligos, rulesUsed } = await preparePlanInputs(req, sources)
    const t0 = Date.now()
    const plan = planCloning(planInput, options)
    const elapsedMs = Date.now() - t0
    if (isFailure(plan)) throw new NoResultError('no-plan', plan.reason, { details: plan.details, fixes: plan.fixes ?? [], chemistry: req.chemistry })
    return formatCloningPlan(plan, req, oligos.length, rulesUsed, elapsedMs)
  },
}

interface FamilyMemberRequest {
  name: string
  parts: PartRequest[]
  chemistry?: 'typeIIS' | 'gibson' | 'hybrid'
  stages?: 'auto' | 'single' | 'two-step' | 'one-pot'
  enzymes?: string[]
  overhangs?: { after: string; sequence: string }[]
  junctionEnzymes?: { after: string; enzyme: string }[]
  existingOligos?: string
  existingOligosText?: string
  rules?: Record<string, number | boolean>
}

interface FamilyPlanRequest {
  members: FamilyMemberRequest[]
  chemistry?: 'typeIIS' | 'gibson' | 'hybrid'
  stages?: 'auto' | 'single' | 'two-step' | 'one-pot'
  enzymes?: string[]
  existingOligos?: string
  existingOligosText?: string
  rules?: Record<string, number | boolean>
  withSequence?: boolean
}

export const planFamilyOperation: HeadlessOperation = {
  name: 'plan-family',
  summary: 'Plans a family of related constructs together (Gibson or Type IIS) so constant parts share the same oligos across members, returning the shared oligo list and each member plan.',
  stable: true,
  request: {
    members: [
      {
        name: 'string',
        parts: [PART_REQUEST_SHAPE],
        'chemistry?': 'enum:typeIIS,gibson,hybrid',
        'stages?': 'enum:auto,single,two-step,one-pot',
        'enzymes?': ['string'],
        'overhangs?': [{ after: 'string', sequence: 'string' }],
        'junctionEnzymes?': [{ after: 'string', enzyme: 'string' }],
        'existingOligos?': 'string',
        'existingOligosText?': 'string',
        'rules?': { '*': 'number|boolean' },
      },
    ],
    'chemistry?': 'enum:typeIIS,gibson,hybrid',
    'stages?': 'enum:auto,single,two-step,one-pot',
    'enzymes?': ['string'],
    'existingOligos?': 'string',
    'existingOligosText?': 'string',
    'rules?': { '*': 'number|boolean' },
    'withSequence?': 'boolean',
  },
  response: {
    counts: {
      alone: 'integer',
      family: 'integer',
      saved: 'integer',
      sharedByAll: 'integer',
    },
    oligos: [
      {
        index: 'integer',
        sequence: 'string',
        length: 'integer',
        usedBy: ['string'],
        existing: 'boolean',
      },
    ],
    members: [
      {
        name: 'string',
        together: 'boolean',
        ok: 'boolean',
        'plan?': PLAN_RESPONSE_SHAPE,
        'error?': { reason: 'string', details: ['string'], fixes: ['string'] },
      },
    ],
    notes: ['string'],
    elapsedMs: 'integer',
  },
  example: {
    chemistry: 'gibson',
    members: [
      {
        name: 'variant-1',
        parts: [
          { name: 'A', map: 'src/fixtures/headless/synthetic-source-1.gb', feature: 'part 1' },
          { name: 'B', map: 'src/fixtures/headless/synthetic-source-2.gb', feature: 'part 2' },
          { name: 'C', map: 'src/fixtures/headless/synthetic-source-3.gb', feature: 'part 3' },
        ],
      },
      {
        name: 'variant-2',
        parts: [
          { name: 'A', map: 'src/fixtures/headless/synthetic-source-1.gb', feature: 'part 1' },
          { name: 'B', map: 'src/fixtures/headless/synthetic-source-2.gb', feature: 'part 2' },
          { name: 'C-rev', map: 'src/fixtures/headless/synthetic-source-3.gb', feature: 'part 3', reversed: true },
        ],
      },
    ],
  },
  notes: [
    'Plans at least two constructs together via `planFamily`: constant parts keep the same oligos across members while changing parts carry the junction tails (Gibson overlaps or Type IIS overhang windows).',
    'Top-level "chemistry", "stages", "enzymes", "existingOligos", "existingOligosText" and "rules" act as defaults for every member and may be overridden per member; every member needs a chemistry (from top level or its own entry).',
    'The family choice is kept only where it yields fewer distinct oligos than planning every member alone ("counts.saved" = alone - family). Hybrid members are planned alone.',
    'Each entry in "members" has "together" (whether the family choice applied to it) and either "ok": true with "plan" (same shape as `plan-cloning`) or "ok": false with "error". If no member has a plan, the operation returns an error of kind "no-plan" (exit code 1).',
    '"oligos" lists every distinct oligo across the whole family (1-based index), its length, which member names use it, and whether it came from the existing oligo list.',
  ],
  async run(req: FamilyPlanRequest) {
    if (req.members.length < 2) throw new BadRequestError('"members" needs at least two constructs')
    const memberNames = req.members.map((m) => m.name)
    if (new Set(memberNames).size !== memberNames.length) throw new BadRequestError('member names must differ from each other')

    const { planFamily } = await import('../tools/cloning/familyPlan')
    const { isFailure } = await import('../tools/cloning/cloningTypes')

    const sources = new Map<string, Awaited<ReturnType<typeof loadConstruct>>>()
    const prepared: ({ name: string; req: PlanRequest } & Awaited<ReturnType<typeof preparePlanInputs>>)[] = []
    for (const [i, m] of req.members.entries()) {
      const chemistry = m.chemistry ?? req.chemistry
      if (!chemistry) throw new BadRequestError(`members[${i}] "${m.name}": give "chemistry" on the member or at the top level`)
      const memberReq: PlanRequest = {
        chemistry,
        parts: m.parts,
        stages: m.stages ?? req.stages,
        enzymes: m.enzymes ?? req.enzymes,
        overhangs: m.overhangs,
        junctionEnzymes: m.junctionEnzymes,
        existingOligos: m.existingOligos ?? req.existingOligos,
        existingOligosText: m.existingOligosText ?? req.existingOligosText,
        rules: req.rules || m.rules ? { ...req.rules, ...m.rules } : undefined,
        withSequence: req.withSequence,
      }
      const p = await preparePlanInputs(memberReq, sources, `members[${i}] "${m.name}"`)
      prepared.push({ name: m.name, req: memberReq, ...p })
    }

    const t0 = Date.now()
    const family = planFamily(prepared.map((p) => ({ name: p.name, parts: p.planInput, options: p.options })))
    const elapsedMs = Date.now() - t0

    const anySucceeded = family.members.some((m) => !isFailure(m.plan))
    if (!anySucceeded) {
      throw new NoResultError('no-plan', 'no member of the family could be planned', {
        members: family.members.map((m) => ({
          name: m.name,
          reason: isFailure(m.plan) ? m.plan.reason : '',
          details: isFailure(m.plan) ? m.plan.details : [],
        })),
      })
    }

    const members = await Promise.all(
      family.members.map(async (m, i) => {
        if (isFailure(m.plan)) {
          return {
            name: m.name,
            together: m.together,
            ok: false,
            error: { reason: m.plan.reason, details: m.plan.details, fixes: m.plan.fixes ?? [] },
          }
        }
        const formatted = await formatCloningPlan(m.plan, prepared[i].req, prepared[i].oligos.length, prepared[i].rulesUsed, elapsedMs)
        return {
          name: m.name,
          together: m.together,
          ok: true,
          plan: formatted,
        }
      }),
    )

    return {
      counts: {
        alone: family.counts.alone,
        family: family.counts.family,
        saved: family.counts.alone - family.counts.family,
        sharedByAll: family.counts.sharedByAll,
      },
      oligos: family.oligos.map((o, idx) => ({
        index: idx + 1,
        sequence: o.sequence,
        length: o.sequence.length,
        usedBy: o.usedBy.map((i) => memberNames[i]),
        existing: o.existing,
      })),
      members,
      notes: family.notes,
      elapsedMs,
    }
  },
}
