// Custom cloning: the shapes shared by the planners (Type IIS, Gibson) and the simulator. A PLAN is what the
// window shows and what a script returns: the oligos, the junctions (overhangs or overlaps), the steps, and the
// verdict of an in-silico run of every reaction against the intended construct.
//
// Rules of the lab these defaults come from (the lab's in-silico cloning notes, 2026-09 to 2026-10, each
// stated after a design failed): the last five nucleotides of every primer's template-binding part
// carry at least 3 G/C; that part carries at least 10 G/C; a Gibson overlap carries at least 10 G/C; an oligo is
// 120 nt at most; the 3' end of a primer is unique on the template the PCR runs on; a Type IIS overhang is read off
// the native sequence at the junction, never invented.

/** The molecule a part is amplified from when that is not the part itself (the source plasmid, a genome). */
export interface PartTemplate {
  sequence: string
  circular: boolean
  /** 0-based index of the part's first base in `sequence`; the part runs forward from there (across the origin of a circular template). */
  start: number
}

/** A short part that no PCR can amplify (an RBS, a linker, a tag) and that therefore travels on the 5' tail of a neighbour's primer. */
export interface CarriedPart {
  id: string
  name: string
  sequence: string
}

export interface CloningPart {
  id: string
  name: string
  /** The part's bases (the bases of its template: carried parts are not in here). */
  sequence: string
  /**
   * Short parts carried in the primers of this part, in construct order: `carriedLeft` stand in front of it, `carriedRight` behind it. The
   * molecule this part is in the reactions is carriedLeft + sequence + carriedRight; only `sequence` is amplified from the template.
   */
  carriedLeft?: CarriedPart[]
  carriedRight?: CarriedPart[]
  /** The molecule the PCR runs on. Without it the part is its own template, which hides binding sites the rest of the source has. */
  template?: PartTemplate
  /**
   * Existing oligos used as they are at the part's outer ends when the part sits at the end of a chain reaction (the start or end
   * of an arc). Ignored where the part has a junction on both sides, since an end that joins a neighbour needs a tailed primer.
   */
  fixedForward?: string
  fixedReverse?: string
  /** The names those oligos carry in the oligo tables; the plan keeps them instead of numbering them "Primer N". */
  fixedForwardName?: string
  fixedReverseName?: string
  /**
   * Existing oligos that ARE the plain primer of an end of the part: `plainForward` is the part's own first bases and nothing else, `plainReverse` the reverse complement of
   * its last bases and nothing else (existingOligos.ts), so a PCR with them makes exactly the part. Gibson takes one wherever the primer of that end carries no overlap (the other
   * primer of the junction carries it), whatever the part's neighbours are; Type IIS reads `fixedForward` / `fixedReverse` above. Ignored on a side that carries short parts.
   */
  plainForward?: string
  plainReverse?: string
  /** The names those oligos carry in the oligo tables (kept in the plan like `fixedForwardName`). */
  plainForwardName?: string
  plainReverseName?: string
}

/** Where a part lies in the intended construct (the parts, joined in order into a circle). */
export interface PartSpan {
  index: number
  id: string
  name: string
  /** 0-based start in the construct. */
  start: number
  length: number
  /** The parts of the user's list this molecule is made of (the part itself plus the short parts its primers carry), in construct order. */
  members?: { id: string; name: string; start: number; length: number; carried: boolean }[]
}

export interface CloningRules {
  /** Longest oligo. */
  maxPrimerLen: number
  /** Shortest template-binding part. */
  minAnnealLen: number
  /** G/C the template-binding part must carry. */
  minAnnealGc: number
  /** G/C among the last five nt of the template-binding part. */
  clampGc: number
  /** Longest 3'-anchored match tolerated at any OTHER site of the template (a second site is listed from this + 1 on). */
  maxOffTargetRun: number
  /**
   * Where no annealing part has a unique 3' end, the longest shared 3' stretch accepted (the primer is then labelled with a warning
   * instead of the design failing). 0 or not above maxOffTargetRun: off.
   */
  relaxedOffTargetRun: number
  /** G/C a Gibson overlap must carry. */
  minOverlapGc: number
  /** Shortest Gibson overlap. */
  minOverlapLen: number
  /** Longest Gibson overlap tried. */
  maxOverlapLen: number
  /** How far (nt) from a junction a Type IIS overhang window may sit. */
  overhangReach: number
  /** Overhangs of one reaction must differ at this many positions, from each other and from each other's reverse complement. */
  overhangDistance: number
  /**
   * The G/C rules (annealing part, last five nt, Gibson overlap) choose between candidates: they do not condemn a design. Off (the
   * default) a primer or overlap that no candidate passes them for stops the plan; on, the best candidate is taken and the plan says
   * which rule it misses. planCloning turns it on for a second pass when the strict pass finds no plan.
   */
  allowRuleMisses: boolean
  /** A second site in the pool that matches a Gibson overlap with at most this share of mismatches is reported (never a reason to stop). */
  nearCopyMismatch: number
}

export const DEFAULT_RULES: CloningRules = {
  maxPrimerLen: 120,
  minAnnealLen: 20,
  minAnnealGc: 10,
  clampGc: 3,
  maxOffTargetRun: 11,
  relaxedOffTargetRun: 14,
  minOverlapGc: 10,
  minOverlapLen: 20,
  maxOverlapLen: 60,
  overhangReach: 8,
  overhangDistance: 2,
  allowRuleMisses: false,
  nearCopyMismatch: 0.12,
}

export interface DesignedPrimer {
  /** "Primer 1" ...: one numbered series for primers and assembly oligos alike. */
  name: string
  /** 5' to 3'. */
  sequence: string
  direction: 'forward' | 'reverse'
  /** The 5' part that does not anneal: clamp, recognition site, spacer, overhang or overlap bases. */
  tail: string
  /** The 3' part that anneals to the template. */
  annealing: string
  /** The molecule it anneals on. */
  template: string
  stage: number
  /** Where the primer sits and what it is for, in words. */
  purpose: string
  /** Type IIS: the enzyme whose recognition site the tail carries, the one that cuts the junction this primer builds (in a one-pot tube the two primers of a PCR can have different ones). */
  enzyme?: string
  annealingGc: number
  /** G/C among the last five nt of the annealing part. */
  clampGc: number
  tm: number | null
  /** What the design could not satisfy for this primer (a second binding site, an existing oligo), in words. */
  warning?: string
  /** An oligo that already exists and was used as it is. */
  existing?: boolean
  /**
   * How many bases at the 3' end of the tail are the bases of a short part this primer carries (a neighbour's RBS, a linker): they are the molecule's own
   * bases, not an overlap or a site. Absent where the tail carries none.
   */
  carried?: number
}

export interface Junction {
  /** The junction after part `index` (0-based; the last one closes the circle). */
  index: number
  leftPart: string
  rightPart: string
  kind: 'overhang' | 'overlap'
  /** The overhang or the overlap, top strand. */
  sequence: string
  /** Type IIS: the enzyme that cuts it. */
  enzyme?: string
  stage: number
  /** 0-based position of its first base in the construct. */
  start: number
  gc: number
  /** Position relative to the junction between the parts, in words. */
  where: string
  /** Index (in the list the user gave) of the part this junction follows. */
  afterPart?: number
  /** Type IIS: every overhang a window at this junction can read (the chosen one included), best first: what may be chosen instead. */
  alternatives?: string[]
}

export interface StageInfo {
  stage: number
  /** What this stage does, one line per reaction. */
  reactions: { name: string; text: string }[]
}

export interface EnzymeReport {
  enzyme: string
  /** Recognition sites per part (index = part). */
  sitesPerPart: number[]
  /** Sites in the whole construct. */
  sitesInConstruct: number
  /** No site in any part: usable for a reaction that joins all parts. */
  cleanEverywhere: boolean
}

interface Verification {
  /** The simulated finished molecule equals the intended construct (either strand, any start). */
  circleEqualsTarget: boolean
  productLength: number | null
  /** Everything the simulation found that the design did not intend: extra PCR products, enzymes cutting inside, overhangs that pair wrongly. */
  problems: string[]
  /** Recognition sites left in the finished molecule, per enzyme of the plan (a step-2 enzyme must have none). */
  sitesInProduct: Record<string, number>
}

export interface CloningPlan {
  chemistry: 'typeIIS' | 'gibson' | 'hybrid'
  target: string
  parts: PartSpan[]
  enzymes: EnzymeReport[]
  stages: StageInfo[]
  primers: DesignedPrimer[]
  junctions: Junction[]
  /** What each reaction produced in the simulation (the arcs of a first step, the finished circle). */
  products: { tube: string; kind: 'typeIIS' | 'gibson'; enzyme?: string; closed: boolean; sequence: string; /** The molecules that went into the reaction, in order. */ inputs: string[]; /** The id of the molecule this linear product is, when a later reaction works on it. */ outputId?: string }[]
  /** The PCR products of the plan, as the simulation made them. */
  amplicons: { name: string; length: number; template: string; /** Id of the molecule (a part, or an earlier reaction's product) the PCR runs on. */ moleculeId: string; stage: number; primers: [string, string]; sequence: string; tube: string; enzyme?: string }[]
  warnings: string[]
  verification: Verification
}

export interface PlanFailure {
  failed: true
  reason: string
  /** What could be measured before it failed (enzyme site counts, candidate counts), to say what would unblock it. */
  details: string[]
}

export const isFailure = (x: CloningPlan | PlanFailure): x is PlanFailure => (x as PlanFailure).failed === true
