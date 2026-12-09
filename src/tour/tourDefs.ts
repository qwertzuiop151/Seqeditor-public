// The tours themselves (prototype 08.12.2026: the welcome tour and one tour for every module of the start page). Texts: his chosen look is the spotlight
// (variant A of the images of 08.12.2026); each sentence says what the element does, taken from the window's own labels and tooltips, so that a tour and its
// window never say two things. A module's tour is keyed by the id of its ToolDef; the three modules that are no tool window have ids of their own
// (`designer`, `enzymes`, `annotate-primers`). The elements are marked in the source with `data-tour="<prefix>-<name>"`.
import type { TourDef } from './tourTypes'

export const WELCOME_TOUR_ID = 'welcome'

export const WELCOME_TOUR: TourDef = {
  id: WELCOME_TOUR_ID,
  steps: [
    // only while no plasmid folder is chosen: the start screen shows this button as its first step, afterwards the step is skipped
    { anchor: 'welcome-folder', title: 'Plasmid folder', text: 'Indexes every sequence file in the folder and its subfolders; any construct then opens by name.' },
    { anchor: 'welcome-open', title: 'Open by name', text: 'Type part of a name to open a construct from the folder.' },
    { anchor: 'welcome-modules', title: 'Modules', text: 'Pinned modules start here; all of them are listed under Tools.' },
    { anchor: 'welcome-help', title: 'Help', text: 'Lists the keyboard shortcuts and what each module does.' },
  ],
}

/** The tours of the modules, by the id of the module's ToolDef. */
export const MODULE_TOURS: Readonly<Record<string, TourDef>> = {
  digest: {
    id: 'digest',
    // the gel and the ranked digests are drawn when the digests are calculated: the tour starts then, or after 4 s with the controls only
    waitFor: { anchor: 'digest-digests', upToMs: 4000 },
    steps: [
      { anchor: 'digest-plasmids', title: 'Plasmids', text: 'Adds plasmids to compare; the suggested digests then tell them apart.' },
      { anchor: 'digest-mode', title: 'Suggested | Manual', text: 'Suggested ranks digests by how well the bands resolve on a gel. Manual digests with a chosen set of enzymes.' },
      { anchor: 'digest-limits', title: 'Limits', text: 'Band sizes, number of bands and enzymes per digest that a suggested digest has to meet.' },
      { anchor: 'digest-gel', title: 'Gel', text: 'Predicted bands of every digest, beside the ladder.' },
      { anchor: 'digest-digests', title: 'Ranked digests', text: 'One row per digest with its fragment sizes. A click shows that digest alone on the gel.' },
    ],
  },
  pcr: {
    id: 'pcr',
    steps: [
      { anchor: 'pcr-mode', title: 'Suggested | Manual | Design', text: 'Suggested lists primer pairs from the oligo tables for the selected region. Manual checks chosen primers. Design makes new ones.' },
      { anchor: 'pcr-primers', title: 'Primers', text: 'The primers of the reaction: paste a sequence, search the oligo tables, or take one from the map with Pick from map.' },
      { anchor: 'pcr-tables', title: 'Oligo tables', text: 'Adds oligo tables (.xlsx or .csv). Suggested pairs are found in them, and Manual looks primers up in them.' },
      { anchor: 'pcr-match', title: 'Match and mismatches', text: 'The 3′ terminal bases of a primer that must match exactly, and the most mismatches per binding site that are listed.' },
      { anchor: 'pcr-topology', title: 'Topology', text: 'Circular allows products across the origin; Linear allows none across the ends.' },
    ],
  },
  'library-search': {
    id: 'library-search',
    prefix: 'library',
    steps: [
      { anchor: 'library-mode', title: 'Search in', text: 'Annotations by name, a DNA motif or oligo on both strands (IUPAC codes), or an amino acid motif in six frames.' },
      { anchor: 'library-query', title: 'Query', text: 'Results update with each keystroke; a feature type and a length range in bp limit the hits.' },
      { anchor: 'library-folders', title: 'Folders', text: 'Every sequence file in these folders and their subfolders is searched. Rescan reads them again after files change.' },
      { anchor: 'library-results', title: 'Results', text: 'One row per hit. A click opens the construct at that place; Add to sends the hit to Custom cloning or a Designer block.' },
    ],
  },
  'random-sequence': {
    id: 'random-sequence',
    prefix: 'random',
    steps: [
      { anchor: 'random-settings', title: 'Settings', text: 'Length and GC content; the same seed gives the same sequence again. Homopolymer runs and repeats can be limited.' },
      { anchor: 'random-sites', title: 'Excluded sites', text: 'Restriction sites and IUPAC motifs that the sequence must not contain; both strands are checked.' },
      { anchor: 'random-open', title: 'Open as new sequence', text: 'Opens the generated sequence as a new construct. Copy bases puts the bases on the clipboard.' },
    ],
  },
  'golden-gate': {
    id: 'golden-gate',
    prefix: 'modular',
    steps: [
      { anchor: 'modular-system', title: 'System', text: 'The assembly system with its enzyme and the overhang of each slot. New system adds one, Settings edits the chosen one.' },
      { anchor: 'modular-kit', title: 'Kit folder', text: 'The folder with the plasmids of the kit, subfolders included; its fragments are listed for the assembly.' },
      { anchor: 'modular-ring', title: 'Slots', text: 'Parts in ring order, one slot per overhang. A click on an empty slot lists the fragments that start at its overhang.' },
      { anchor: 'modular-product', title: 'Open product', text: 'Opens the product as a new construct with the annotations of its parts, once the ring is closed.' },
    ],
  },
  'custom-cloning': {
    id: 'custom-cloning',
    prefix: 'custom',
    steps: [
      { anchor: 'custom-parts', title: 'Parts', text: 'Parts are added from the map of an open construct: right-click a selection or feature, then Add to Custom cloning.' },
      { anchor: 'custom-method', title: 'Method', text: 'Type IIS joins parts by their overhangs, Gibson by overlapping ends. Type IIS + Gibson uses both.' },
      { anchor: 'custom-steps', title: 'Steps', text: 'Joins the parts in one reaction or in two steps; Automatic leaves the choice to the planner.' },
      { anchor: 'custom-enzymes', title: 'Enzymes', text: 'Restricts the plan to the chosen Type IIS enzymes. Without a choice the planner uses the best of all usable enzymes.' },
      { anchor: 'custom-settings', title: 'Settings', text: 'Limits and rules of the planner: primers, overlaps, overhangs and short parts.' },
    ],
  },
  'align-reads': {
    id: 'align-reads',
    prefix: 'align',
    steps: [
      { anchor: 'align-reference', title: 'Reference', text: 'The construct that the reads are aligned to.' },
      { anchor: 'align-add', title: 'Add reads', text: 'Adds sequencing reads (.ab1, FASTA, FASTQ, GenBank); reads can also be dropped onto the window.' },
      { anchor: 'align-run', title: 'Align', text: 'Aligns the selected reads to the construct and shows the alignment in this window.' },
    ],
  },
  'linear-map': {
    id: 'linear-map',
    prefix: 'slide',
    steps: [
      { anchor: 'slide-style', title: 'Drawing', text: 'Boxes to scale, OGDRAW linear or OGDRAW circular: three ways to draw the construct on the slide.' },
      { anchor: 'slide-features', title: 'Annotations', text: 'A click puts an annotation on the slide or takes it off; each can get a name and a colour class.' },
      { anchor: 'slide-preview', title: 'Preview', text: 'The slide as it will be saved.' },
      { anchor: 'slide-save', title: 'Save PowerPoint', text: 'Writes the slide as a one-slide .pptx file.' },
    ],
  },
  'gc-profile': {
    id: 'gc-profile',
    prefix: 'gc',
    steps: [
      { anchor: 'gc-window', title: 'Window (nt)', text: 'The length of the sliding window in which GC content is averaged along the construct.' },
      { anchor: 'gc-stats', title: 'Whole construct', text: 'GC content of the whole construct, and the windows with the lowest and highest GC; a click selects that window.' },
      { anchor: 'gc-plot', title: 'Profile', text: 'GC content along the construct with its features underneath; a click selects the window at that position.' },
    ],
  },
  'local-structure': {
    id: 'local-structure',
    prefix: 'structure',
    steps: [
      { anchor: 'structure-molecule', title: 'Molecule', text: 'RNA uses the Turner 2004 and DNA the Mathews 2004 energy parameters.' },
      { anchor: 'structure-window', title: 'Window (nt)', text: 'The length of the window whose minimum free energy is calculated at each position.' },
      { anchor: 'structure-stats', title: 'Mean and lowest', text: 'Mean minimum free energy of all windows, and the lowest window; a click selects it.' },
      { anchor: 'structure-plot', title: 'Profile', text: 'Minimum free energy of each window along the construct, with its features underneath. A click selects the window.' },
    ],
  },
  'rna-folding': {
    id: 'rna-folding',
    prefix: 'rna',
    // the structures are drawn when the fold is done (seconds for a long region): the tour starts then, or after 15 s with the settings only
    waitFor: { anchor: 'rna-structures', upToMs: 15000 },
    steps: [
      { anchor: 'rna-region', title: 'Region', text: 'First and last base of the folded region; a selection in the construct sets it. Every change folds again.' },
      { anchor: 'rna-molecule', title: 'Molecule', text: 'RNA uses the Turner 2004 and DNA the Mathews 2004 energy parameters.' },
      { anchor: 'rna-pairs', title: 'Lonely pairs', text: 'Excluded forbids isolated base pairs; Allowed lets them form.' },
      { anchor: 'rna-temperature', title: 'Temperature', text: 'The energy parameters are rescaled to this temperature, 0 to 100 °C.' },
      { anchor: 'rna-structures', title: 'Structures', text: 'The MFE structure and the centroid structure as drawings with their dot-bracket text; each can be copied or saved.' },
      { anchor: 'rna-plots', title: 'Plots', text: 'The base-pair probabilities as a dot plot, and the mountain plot of the MFE, ensemble and centroid structure.' },
    ],
  },
  'codon-optimize': {
    id: 'codon-optimize',
    prefix: 'codon',
    steps: [
      { anchor: 'codon-host', title: 'Host', text: 'Expression host; its codon usage determines the choice of codons.' },
      { anchor: 'codon-strategy', title: 'Strategy', text: 'Max. CAI takes the best codon everywhere, Top CAI samples among the near-best, Frequency-matched samples by usage.' },
      { anchor: 'codon-avoid', title: 'Excluded sites', text: 'Restriction sites and motifs that the optimized sequence must not contain; both strands are checked.' },
      { anchor: 'codon-result', title: 'Before and after', text: 'CAI, GC content, GC3 and direct repeats of the sequence, before and after optimization.' },
      { anchor: 'codon-open', title: 'Open as new construct', text: 'Opens the optimized sequence as a new construct with its annotations. Replace selection edits the open construct instead.' },
    ],
  },
  'silent-mutations': {
    id: 'silent-mutations',
    prefix: 'silent',
    steps: [
      { anchor: 'silent-goal', title: 'Goal', text: 'Remove a site, introduce a site or adjust GC, each by synonymous substitutions that leave the protein unchanged.' },
      { anchor: 'silent-frame', title: 'Reading frame', text: 'Codons are read in this frame; the annotated frame is the default, +0, +1 and +2 override it.' },
      { anchor: 'silent-sites', title: 'Sites', text: 'Enzymes whose site is in the selection (remove) or can be created without changing the protein (introduce), or a DNA motif.' },
      { anchor: 'silent-proposals', title: 'Proposals', text: 'Ordered by number of base changes; ticked changes are applied to the construct in one undo step.' },
    ],
  },
  designer: {
    id: 'designer',
    steps: [
      { anchor: 'designer-blocks', title: 'Blocks', text: 'Each box is one block of the design. A click selects it, a drag moves it, a drag on its right edge changes its length.' },
      { anchor: 'designer-add', title: 'Add block', text: 'Appends a block at the end of the row; the plus signs between blocks insert one at that place.' },
      { anchor: 'designer-send', title: 'Send to Custom cloning', text: 'Hands the sequences of the blocks over to Custom cloning as its parts, in design order.' },
      { anchor: 'designer-export', title: 'Export GenBank', text: 'Writes a GenBank file with one feature per block; blocks without a sequence become placeholder bases (N).' },
    ],
  },
  'annotate-primers': {
    id: 'annotate-primers',
    prefix: 'annotate',
    steps: [
      { anchor: 'annotate-range', title: 'Range', text: 'Searches the selection or the whole sequence for binding oligos.' },
      { anchor: 'annotate-tables', title: 'Oligo tables', text: 'Adds oligo tables (.xlsx or .csv). Every oligo that binds the construct can then be annotated as a primer.' },
      { anchor: 'annotate-match', title: 'Match', text: 'Full length only matches whole oligos. The second choice also annotates oligos with a 5′ tail over their 3′ part.' },
      { anchor: 'annotate-hits', title: 'Matches', text: 'Each binding oligo with its strand, position and the number of bases matched.' },
      { anchor: 'annotate-run', title: 'Annotate', text: 'Writes the matches onto the construct as primers, in one undo step.' },
    ],
  },
  enzymes: {
    id: 'enzymes',
    steps: [
      { anchor: 'enzymes-groups', title: 'Cutter groups', text: 'One tick shows every enzyme that cuts the construct once, twice or three times, or every Type IIS enzyme.' },
      { anchor: 'enzymes-search', title: 'Search', text: 'Finds an enzyme by name; Enter ticks the top match.' },
      { anchor: 'enzymes-cutters', title: 'Only cutters', text: 'Limits the list to the enzymes that cut this construct.' },
      { anchor: 'enzymes-list', title: 'Enzyme list', text: 'A ticked enzyme shows its cut sites; the number behind a name is how often it cuts the construct.' },
      { anchor: 'enzymes-custom', title: 'New enzyme', text: 'Adds an enzyme that is not in the list, by its name, recognition site and cut positions.' },
    ],
  },
}

/** Every tour there is (the guard test reads them all). */
export const ALL_TOURS: readonly TourDef[] = [WELCOME_TOUR, ...Object.values(MODULE_TOURS)]
