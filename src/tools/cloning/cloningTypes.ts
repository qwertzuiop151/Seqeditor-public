// Custom cloning: the shapes shared by the planners (Type IIS, Gibson) and the simulator. A PLAN is what the
// window shows and what a script returns: the oligos, the junctions (overhangs or overlaps), the steps, and the
// verdict of an in-silico run of every reaction against the intended construct.
//
// Rules of the lab these defaults come from (the lab's in-silico cloning notes, 2026-09 to 2026-10, each
// stated after a design failed): the last five nucleotides of every primer's template-binding part
// carry at least 3 G/C; that part carries at least 10 G/C; a Gibson overlap carries at least 10 G/C; an oligo is
// 120 nt at most; the 3' end of a primer is unique on the template the PCR runs on; a Type IIS overhang is read off
// the native sequence at the junction, never invented. The rules of the short parts (an oligo preferably under 100 nt,
// the clamp on EVERY oligo, never two oligos the same way over the same sequence, no Tm in a design decision, short
// overlaps, a functional part never shortened) are named with their source in shortParts.ts (SHORT_PART_RULES).

/** The molecule a part is amplified from when that is not the part itself (the source plasmid, a genome). */
export interface PartTemplate {
  sequence: string
  circular: boolean
  /** 0-based index of the part's first base in `sequence`; the part runs forward from there (across the origin of a circular template). */
  start: number
  /** The name of the source construct (the window it was taken from): the name of the window that shows it again. */
  name?: string
  /** The whole record of the source as GenBank text, annotations included, kept WITH the part so that the source can be shown where the original file is gone (`sourceToOpen.ts`). Absent for a source above `MAX_STORED_RECORD_BASES` and for a list stored before this was kept. */
  genbank?: string
}

/**
 * How a part is made when it is not made by PCR on a template: from annealed oligos (a duplex that presents the overhangs of its neighbours) or by overlap-extension PCR (tiles that
 * assemble the part, which the outer primers then amplify). Absent = PCR, the default; shortParts.ts says where each way applies.
 */
export type MadeBy = 'annealed' | 'overlap'

/**
 * A short part that no PCR can amplify (an RBS, a linker, a tag) and that therefore travels on the 5' tail of a neighbour's primer. A part of 71 up to 2 x 70 bp travels on the tails of
 * BOTH neighbours: it is then two carried parts of one id, each a `piece` (the first carried by the left neighbour, the second by the right one).
 */
export interface CarriedPart {
  id: string
  name: string
  /** The bases this neighbour carries: the whole part, or one piece of it. */
  sequence: string
  /** Set where only a piece of the part is carried: where the piece starts in the part (0 for the first piece), and how long the whole part is. */
  piece?: { from: number; whole: number }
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
   * How the part is made when not by PCR on its template (the choice of the parts list). `overlap`: the part is assembled from tiles and amplified with the outer primers the planner designs,
   * so it has no template of its own here (`templateForPlanners` drops it); `annealed`: the part is a duplex of two oligos that presents the overhangs of its neighbours (Type IIS only).
   */
  madeBy?: MadeBy
  /**
   * Existing oligos used as they are at the part's outer ends when the part sits at the end of a chain reaction (the start or end
   * of an arc). Ignored where the part has a junction on both sides, since an end that joins a neighbour needs a tailed primer, and
   * where the end of the arc joins another arc by a Gibson overlap (Type IIS + Gibson), which rides on the outer primer as its tail.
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
  /**
   * The parts of the user's list this molecule is made of (the part itself plus the short parts its primers carry), in construct order. A member that is only a PIECE of a part (a part
   * carried half on each of its neighbours) says where its first base lies in the part (`from`) and how long the whole part is (`whole`): `start - from` is where the part starts in
   * the construct, whichever piece it is, and a consumer places the part's annotations from there, once.
   */
  members?: { id: string; name: string; start: number; length: number; carried: boolean; from?: number; whole?: number }[]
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
  /**
   * Where no candidate annealing part of an end has a unique 3' end (the part lies in a repeat of its template: a part of a mitogenome), the uniqueness is a label too: the best candidate by the
   * G/C rules is taken and the primer says how many sites its 3' end matches (primerDesign.chooseAnnealing), instead of the end being refused (issues #243 and #240, a project rule). Off by
   * default, and turned on by planCloning only for its LAST attempt, after every plan with unique 3' ends has failed: a part of up to `maxSplitPart` bases that stands twice in its source is
   * carried on its neighbours' primers, which is better than a PCR whose primers bind twice.
   */
  allowSharedEnds: boolean
  /** A second site in the pool that matches a Gibson overlap with at most this share of mismatches is reported (never a reason to stop). */
  nearCopyMismatch: number
  // ---- short parts (shortParts.ts): the limits of the three ways to make a part that no PCR makes ----
  /** The most bases of short parts that ONE neighbour's primer carries (a tail shares the oligo with the annealing part, the clamp and the site). */
  maxCarried: number
  /** The longest part that is carried half on each neighbour: two carried sides. */
  maxSplitPart: number
  /** The longest part made by overlap extension. */
  maxOverlapExtensionPart: number
  /** The most tiles (the oligos between the two outer primers) of an overlap-extension part. */
  maxTiles: number
  /** The overlap of two neighbouring oligos of an overlap-extension part: one unique window of this length. */
  tileOverlap: number
  /** An oligo is preferably shorter than this (`maxPrimerLen` is the limit). */
  preferredOligoLen: number
  /** The longest double-stranded core of an annealed duplex (its oligos then stay within `maxPrimerLen`). */
  maxDuplexCore: number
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
  allowSharedEnds: false,
  nearCopyMismatch: 0.12,
  maxCarried: 70,
  maxSplitPart: 140,
  maxOverlapExtensionPart: 500,
  maxTiles: 6,
  tileOverlap: 20,
  preferredOligoLen: 100,
  maxDuplexCore: 110,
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
  /**
   * An oligo of an annealed duplex: how many bases at its 5' end are the single-stranded overhang it presents to the neighbour (the rest pairs with the other oligo of the duplex). Absent for
   * every other oligo.
   */
  presents?: number
  /**
   * An oligo that is no primer of a PCR: a tile of an overlap-extension part, or one strand of an annealed duplex. Its Tm stays empty (no number is invented for it) and no design decision reads one.
   */
  madeFor?: MadeBy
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
  /** Gibson: the amplicon whose primer carries the overlap as its 5' tail ('left': the amplicon before the junction, 'right': the one after it). */
  overlapOn?: 'left' | 'right'
  /** Gibson: the amplicons the overlap can be on at this junction (the one it is on included); one entry where the other side has no valid overlap or the lab's rules keep it on one side. */
  canBeOn?: ('left' | 'right')[]
  /** Gibson: why the overlap cannot be on an amplicon, for each side that is not in `canBeOn` (the reason the switch of the junction gives; absent where the plan failed and only the chosen side is known). */
  cannotBeOn?: Partial<Record<'left' | 'right', OverlapRefusal>>
  /** Gibson: the amplicons the overlap can be on only as the best possible one there, which misses what `OverlapRefusal` says (the switch offers them and says so; the plan with such a side is made with the miss labelled). */
  weakOn?: Partial<Record<'left' | 'right', OverlapRefusal>>
}

/**
 * Why no overlap can be made with one amplicon carrying it at a junction: no stretch of up to `upTo` nt at the end holds the G/C of the rule or melts as high as the standard overlap, `tm` C (`tm`), no such stretch of up to `upTo` nt occurs once only (`unique`), or the lab's rule
 * for a part made by overlap extension keeps the overlap on the other amplicon (`rule`).
 */
export type OverlapRefusal = { kind: 'tm'; tm: number; upTo: number } | { kind: 'unique'; upTo: number } | { kind: 'short'; upTo: number } | { kind: 'rule' }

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

/** A part that is made from oligos instead of by PCR on a template of its own. The oligos are entries of `CloningPlan.primers`, by index (a rename of an oligo cannot separate them). */
export interface MadePart {
  /** The id and the name of the part. */
  id: string
  name: string
  mode: MadeBy
  /**
   * The oligos made for it, in order along the part: the two strands of an annealed duplex (top, bottom), or the tiles of an overlap-extension part. The outer primers of an overlap-extension part are
   * the primers of its PCR (`amplicons`) and are not listed here.
   */
  oligos: number[]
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
  /**
   * The products of the plan, as the simulation made them: the PCRs, and the duplex of an annealed part (`made`, no PCR: its two oligos stand in `primers`, its sequence is the double-stranded stretch
   * with the overhang of the left end on the top strand and the overhang of the right end on the bottom strand).
   */
  amplicons: { name: string; length: number; template: string; /** Id of the molecule (a part, or an earlier reaction's product) the PCR runs on. */ moleculeId: string; stage: number; primers: [string, string]; sequence: string; tube: string; enzyme?: string; /** Not a PCR: made from annealed oligos. */ made?: 'annealed' }[]
  warnings: string[]
  /** Gibson with the steps on Automatic: the plan has more than one reaction because one reaction was tried first and was not usable; why (the reasons the planner found). Absent where one reaction was made or the user chose the steps. */
  twoStepsBecause?: string[]
  verification: Verification
  /** The parts that are made from oligos (absent where none is). */
  made?: MadePart[]
}

/** What the user can do about a part that stops the plan: make it another way (the part, the way and the words of the button). */
export interface PlanFix {
  partId: string
  partName: string
  length: number
  madeBy: MadeBy
  /** The words of the button. */
  label: string
}

export interface PlanFailure {
  failed: true
  reason: string
  /** What could be measured before it failed (enzyme site counts, candidate counts), to say what would unblock it. */
  details: string[]
  /** Parts that stop the plan and a way to make each one that applies (the failure note offers a button for each). */
  fixes?: PlanFix[]
}

export const isFailure = (x: CloningPlan | PlanFailure): x is PlanFailure => (x as PlanFailure).failed === true
