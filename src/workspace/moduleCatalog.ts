// THE ONE DESCRIPTION OF EVERY MODULE — what it does and which group it belongs to.
//
// NO EXAMPLES ANY MORE (30.10.2026: the start page must be readable at a glance, and an
// example line under every module was too much text). What a group of modules has in common is said
// ONCE, as the group's `note`, not repeated per module ("simulated gel" for the gel modules).
//
// Until 2026-10-09 there were three copies of this list: a hand-written array on the start screen
// (name + sentence + example), the bar items (label + tooltip + keywords, no sentence) and the F1
// help, derived from the bar. So a module had three names (tile, menu, window title), and the one
// sentence that said what it DOES vanished the moment a construct was open, because only the start
// screen carried it (UX review 09.10.2026, S1-09/S1-12/S3-05). Now the start screen's tiles, the
// Tools menu rows, the bar tooltips and the help table all render THIS record, keyed by bar item id.
//
// Wording rules: what the module does FOR THE USER, scientific English,
// no "you", no internals.
//
// Pure data: no React, no OVE, so tests can read it.

export type ModuleGroup = 'find' | 'digest' | 'design' | 'verify' | 'view'

/** Group order and headings, used by the start screen and the Tools menu alike. `note` is what every
 *  module of the group shares, said once under the heading on the start screen. */
export const MODULE_GROUPS: { id: ModuleGroup; label: string; note?: string }[] = [
  { id: 'find', label: 'Find' },
  // Every module that draws a gel is in this group (PCR check moved here from Verify, 30.10.2026),
  // so the one sentence about the simulated gel is true of each row under it.
  { id: 'digest', label: 'Digest and PCR', note: 'Each result is shown on a simulated agarose gel.' },
  { id: 'design', label: 'Design' },
  { id: 'verify', label: 'Verify' },
  { id: 'view', label: 'View' },
]

export interface ModuleInfo {
  group: ModuleGroup
  /** One sentence: what the module does for the user. */
  what: string
  /** Set larger on the start screen — the three a lab reaches for most (2026-10-09). */
  prime?: boolean
  /** Listed on the start screen. Off only where the module cannot start right after a construct is opened: BLAST and Enzymes
   *  cutting here act on a selected region (queued from the start screen they would start on nothing). Enzymes, GC profile and
   *  Local structure were off as "what every sequence editor has" until UI prototype F7 (28.11.2026): a first-time user did not
   *  find them, and cut sites are the first thing looked for. */
  tile?: boolean
  /** Released, not finished: the Tools menu, the start screen and the module's own window carry "Work in progress" (2026-10-29). */
  wip?: boolean
  /** Not a module of its own (already permanently in the top bar, e.g. Display options gear, Open construct field):
   *  hidden from the Tools menu browsing columns, F1 modules table, and pin controls, but still findable in the Tools search. */
  searchOnly?: boolean
}

export const MODULE_INFO: Record<string, ModuleInfo> = {
  'tool:library-search': {
    group: 'find',
    prime: true,
    tile: true,
    what: 'Searches all constructs in a folder for features, DNA sequences and protein motifs.',
  },
  'annotate-primers': {
    group: 'find',
    prime: true,
    tile: true,
    what: 'Searches an oligo table and finds all primers binding to the sequence.',
  },
  // UI prototype F1 (28.11.2026): the daily search inside a construct, until then reachable only by Ctrl+F.
  find: {
    group: 'find',
    what: 'Finds a DNA sequence, a feature name or a note in the active construct (Ctrl+F).',
  },
  // UI prototype N6 (28.11.2026): not modules, but looked for in the module search.
  // Search-only (12.12.2026): both already live permanently in the top bar, so they stay out of the
  // Tools menu browsing columns and cannot be pinned a second time.
  'open-construct': {
    group: 'find',
    searchOnly: true,
    what: 'Opens a construct from the plasmid folder by name, or any sequence file.',
  },
  'display-options': {
    group: 'view',
    searchOnly: true,
    what: 'Shows or hides annotation tracks, translations and ORFs, and sets the letter size.',
  },
  'enzymes-here': {
    group: 'find',
    what: 'Lists the enzymes that cut within the selection, with their positions.',
  },
  blast: {
    group: 'find',
    what: 'Submits the selected sequence to NCBI BLAST.',
  },
  // Issue #206 (2026-11-19): ONE digest module. It holds what Optimal digest, Manual digest and Compare digests were three
  // modules for (accepted the same day), and it took `prime` from Optimal digest.
  'tool:digest': {
    group: 'digest',
    prime: true,
    tile: true,
    what: 'Suggests diagnostic digests for one or several plasmids and predicts the gel for any chosen set of enzymes.',
  },
  'tool:silent-mutations': {
    group: 'design',
    tile: true,
    what: 'Proposes synonymous substitutions that remove or introduce a restriction site.',
  },
  'tool:codon-optimize': {
    group: 'design',
    tile: true,
    what: 'Recodes a coding sequence for a target organism, excluding chosen restriction sites.',
  },
  'tool:random-sequence': {
    group: 'design',
    tile: true,
    what: 'Generates random DNA of defined length and GC content, free of chosen restriction sites.',
  },
  'tool:golden-gate': {
    group: 'design',
    tile: true, // no Work in progress mark since 01.12.2026 (declared finished: end-to-end gate against an independent program, packaged-build flows)
    what: 'Assembles plasmids with matching overhangs into the finished construct, with its map.',
  },
  'tool:custom-cloning': {
    group: 'design',
    tile: true, // on the start page since 30.10.2026; no Work in progress mark since 06.11.2026 (declared finished)
    what: 'Plans a Gibson or Type IIS assembly of freely chosen sequences and gives the oligos.',
  },
  design: {
    group: 'design',
    tile: true,
    what: 'Outlines a construct as a series of named blocks before any sequence exists.',
  },
  // 2026-11-19: ONE PCR module. It holds what "PCR specificity check" and "Find PCR primers" were two modules for.
  'tool:pcr': {
    group: 'digest',
    tile: true,
    what: 'Predicts every product of chosen primers on the template, finds primer pairs in the oligo tables for a selected region, and designs new primers for exactly that region.',
  },
  'tool:align-reads': {
    group: 'verify',
    tile: true,
    // Not .ab1 only (30.10.2026): reads are also taken as FASTA or GenBank; the chromatogram
    // exists only for .ab1 (align/loadReads.ts READ_EXTS).
    what: 'Aligns sequencing reads (.ab1, FASTA, FASTQ, GenBank) to the construct and shows each difference, with the chromatogram for .ab1.',
  },
  // 2026-11-19: built from the approved standalone linear-map page; its own window, so a selected region is taken over.
  'tool:linear-map': {
    group: 'view',
    tile: true,
    wip: true,
    what: 'Makes a one-slide PowerPoint map of a construct or a selected region, every feature drawn to scale; features are chosen by clicking them.',
  },
  'tool:gc-profile': {
    group: 'view',
    tile: true,
    what: 'Plots GC content along the construct, aligned with its features.',
  },
  // issue #217 (2026-11-25): local secondary structure, the minimum free energy of a sliding window (ViennaRNA's model).
  'tool:local-structure': {
    group: 'view',
    tile: true,
    what: 'Plots the folding free energy of a sliding window along the construct, aligned with its features.',
  },
  'tool:rna-folding': {
    group: 'view',
    tile: true,
    what: 'Predicts the secondary structure of a selected region and the probability of each base pair.',
  },
  enzymes: {
    group: 'view',
    tile: true,
    what: 'Selects the restriction enzymes whose cut sites the maps show.',
  },
}

/** The catalogue entry for a bar item. */
export const moduleInfoOf = (id: string): ModuleInfo | undefined => MODULE_INFO[id]

/**
 * What a NEW installation has in the bar. The old default pinned everything: twenty entries, of
 * which a 1600 px window shows nine, and on the start screen seventeen were grey — a wall of dead
 * buttons as the first thing seen, and the modules dropped without a word (UX review 09.10.2026,
 * S1-08). A set already stored in localStorage is untouched by this.
 *
 * Since 2026-11-19 the whole middle of the bar is the user's: nothing is fixed there (View, Translation and Font size
 * are the display options behind the gear, Enzymes is a module like any other). The default is the list of what is
 * done most often, in that order: Annotate primers, Search library, Digest, PCR and Align sequencing reads,
 * with Enzymes pinned by default as well.
 */
export const DEFAULT_PINNED_IDS = ['enzymes', 'annotate-primers', 'tool:library-search', 'tool:digest', 'tool:pcr', 'tool:align-reads']
