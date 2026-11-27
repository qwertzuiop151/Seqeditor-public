// The topology a construct OPENS with: a ring, whatever its file says (issues #199/#200, 13.11.2026).
//
// A GenBank LOCUS line, a FASTA header or a SnapGene file states circular or linear, and that statement is
// not reliable: it is lost or wrong often enough to have caused four separate reports (#66 and #74, the PCR
// check and the digest, then #199 and #200: pDC126f.gb says `linear` in its LOCUS line, so Custom cloning
// could not read a part across the origin and the origin of the map could not be moved). The rule
// "ignore the plasmid metadata" was already followed by the tool windows
// (`tools/TopologyToggle.tsx`); it is applied HERE, once, at the place every reader of a file goes through
// (`parseSequenceFile`), so the sequence window, the cut-site panels, Custom cloning, the library index and
// the Golden Gate fragment index all see the same answer.
//
// Linear is an explicit choice, made in the window (`seqview/SelectionStatusBar.tsx`), never inherited from a
// file. Three sources are NOT read through this rule on purpose:
//   - a document a module of this app produced and opens itself (`ToolResultApi.openFile`: a cloning
//     product, the assembly map, a generated sequence, a FASTQ read opened as a sequence). Its topology was
//     written by the app a moment ago, so it is kept (`ParseOptions.statedTopology`): a product stays the
//     ring its LOCUS says, a generated sequence or a read stays the line it is;
//   - a `.sbd` states its topology in a byte of its own (`SBLinear`), which agreed with SnapGene in 21 of 21
//     labelled files (BACKLOG, .sbd reader), so it is data and not metadata that happens to be wrong;
//   - a FASTQ read is a linear piece of a molecule by nature.

/** Marks a freshly parsed construct as circular. Returns the same object. */
export function openedAsCircular<T extends { circular?: boolean }>(sequenceData: T): T {
  sequenceData.circular = true
  return sequenceData
}
