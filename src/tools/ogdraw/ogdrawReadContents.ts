// OGDRAW's reading of the annotation into its feature list: GeneMap::Plastome::_read_contents (circular) and GeneMap::Linear::_read_contents
// (linear), ported line by line on a BioPerl-like mutable feature model (Bio::Seq add/remove_SeqFeatures, Bio::SeqFeature::Generic), with
// the helpers they call (_is_singular_gene_feature, _is_polycistronic_gene, ToolBox::is_same_feature, ToolBox::trunc_with_features).
//
// Quirks of 1.1.1 kept on purpose, because they decide what is drawn:
// - a feature whose sub-parts lie on different strands has no strand in BioPerl and is skipped, unless its span exceeds MIN_SPLIT_SIZE;
// - a join longer than MIN_SPLIT_SIZE (3500 bp) is replaced by one feature per part (type of the parent, named by /gene);
// - "polycistronic" genes (same span as a prim_transcript/mRNA that contains another gene) are renamed 'nicht_malen' and never drawn;
// - the operon features OGDRAW creates have no strand and are therefore skipped: polycistronic transcripts are never drawn;
// - removing an element from the list skips the check of the element after it (Perl splice inside a while loop with $e++); see
//   deviation c below.
// Deviation (defect a, MIN_SPLIT_SIZE): 1.1.1's circular code removes every feature with the SAME SPAN as a long join, so a long
// cis-spliced gene (gene = one range, CDS = join over > 3.5 kb, tobacco mitochondrial nad4/nad7) loses its gene feature while the CDS
// parts are not drawable: the gene vanishes. Here only the join itself is removed, as 1.1.1's own linear code does.
// Deviation (defect c, the skipped element): after removing a long join the Perl's loop moves on by one and so never checks the element
// that slid into its place. Where that element is a second long join (Z00044: gene rps12 and its intron, both across the origin) it
// stays as one feature and is drawn as a 294 degree white arc over the inner ring. Here the loop checks every element.
// Plasmid mode ("draw all chosen", `keepAll`): no gene is hidden as 'nicht_malen', and a join whose parts disagree in strand is drawn on
// the strand of its first part instead of being skipped.
import { extractFeatureName } from './ogdrawClasses'
import { bpEnd, bpStart, bpStrand, type BpLocation, type OgdrawPart, type OgdrawRecord } from './ogdrawRecord'

export const MIN_SPLIT_SIZE = 3500
export const MAX_GENE_SIZE = 10000

/** A Bio::SeqFeature::Generic as OGDRAW uses it: primary tag (OGDRAW renames it), location, tags. */
export interface BpFeature { primaryTag: string; loc: BpLocation; tags: Record<string, string[]> }
/** A Bio::Seq with its feature array. */
export interface BpSeq { length: number; sequence: string; circular: boolean; features: BpFeature[] }

const start = (f: BpFeature): number => bpStart(f.loc)
const end = (f: BpFeature): number => bpEnd(f.loc)
/** Perl's numeric view of a strand (undef is 0). */
const strandNum = (f: BpFeature): number => bpStrand(f.loc) ?? 0
const nameOf = (f: BpFeature): string => extractFeatureName(f.primaryTag, f.tags)

export function bpSeqFromRecord(r: OgdrawRecord): BpSeq {
  return {
    length: r.length, sequence: r.sequence, circular: r.circular,
    features: r.features.map((f) => ({
      primaryTag: f.type,
      loc: { split: f.split, parts: f.parts.map((p) => ({ ...p })) },
      tags: Object.fromEntries(Object.entries(f.qualifiers).map(([k, v]) => [k, [...v]])),
    })),
  }
}

function isSingularGeneFeature(feature: BpFeature, feats: BpFeature[]): boolean {
  const n = nameOf(feature)
  for (const f of feats) {
    if (start(f) !== start(feature) && end(f) !== end(feature) && f.primaryTag === 'gene' && n === nameOf(f)) return false
  }
  return true
}

function isPolycistronicGene(test: BpFeature, operons: BpFeature[]): boolean {
  return operons.some((o) => start(o) === start(test) && end(o) === end(test) && test.primaryTag !== '_operon_')
}

const isSameFeature = (test: BpFeature, arr: BpFeature[]): boolean => arr.some((e) => start(e) === start(test) && end(e) === end(test))

/** Bio::SeqFeature::Generic::start's test: a join whose parts run up to the last base and on from base 1 on the same strand. */
export function cutByOrigin(f: BpFeature, length: number): boolean {
  if (!f.loc.split) return false
  const p = f.loc.parts
  for (let i = 1; i < p.length; i++) if (p[i - 1].end === length && p[i].start === 1 && p[i - 1].strand === p[i].strand) return true
  return false
}

export interface ReadResult {
  /** Features that survived the preprocessing, with BioPerl's start/end/strand, in the order of the sequence's feature array. */
  kept: { feature: BpFeature; name: string; start: number; end: number; strand: number; type: string }[]
  foundTypes: string[]
}

/**
 * The shared part of both _read_contents subs. `mode` selects the removal rule (see the header) and, for the linear map, whether a join
 * across the origin is cut into its parts (defect b: 1.1.1 draws it as one box from its last part back to its first).
 */
export interface ReadOptions {
  /** 1.1.1's circular removal of every feature with the span of a long join (defect a); off = only the join itself. */
  sameSpanRemoval?: boolean
  /** Linear: cut a join across the origin of a circular sequence into its parts (defect b); default on. */
  splitAcrossOrigin?: boolean
  /** Check every element of the removal loop (defect c); default on, off = 1.1.1's skipped element. */
  checkEveryElement?: boolean
  /** Plasmid mode: keep polycistronic genes and strandless joins (see the header). */
  keepAll?: boolean
}

export function readContents(seq: BpSeq, mode: 'circular' | 'linear', opts: ReadOptions = {}): ReadResult {
  let feats = [...seq.features]
  const seenTrnas = new Set<string>()
  const foundOperons: BpFeature[] = []
  const largeSplits: BpFeature[] = []

  for (const feat of feats) {
    const featName = nameOf(feat)
    const featSize = Math.abs(end(feat) - start(feat))
    if (/prim_transcript|mrna/i.test(feat.primaryTag)) {
      for (const f of feats) {
        if (start(f) >= start(feat) && end(f) <= end(feat) && featName !== nameOf(f) && /gene|trna|cds/i.test(f.primaryTag) && strandNum(f) === strandNum(feat)) {
          seq.features.push({ primaryTag: '_operon_', loc: { split: false, parts: [{ start: start(feat), end: end(feat), strand: undefined }] }, tags: {} })
          foundOperons.push(feat)
          break
        }
      }
    }
    if (/trna/i.test(feat.primaryTag)) seenTrnas.add(featName)
    const acrossOrigin = mode === 'linear' && opts.splitAcrossOrigin !== false && seq.circular && cutByOrigin(feat, seq.length)
    // plasmid mode, circular: a join that is nothing but one stretch across the origin (x..last base, 1..y) is ONE block with one label,
    // as OGDRAW 1.3.1 draws it; BioPerl's |end - start| measures it the long way round (join(7865..8299,1..2251) of 8,299 bp: 5,614
    // instead of 2,686), which split it into two labelled blocks with a seam at the origin (24.11.2026, the reference five-block vector)
    const oneStretchAcrossOrigin = mode === 'circular' && opts.keepAll === true && seq.circular && feat.loc.parts.length === 2 && cutByOrigin(feat, seq.length)
    if (feat.loc.split && !oneStretchAcrossOrigin && (featSize > MIN_SPLIT_SIZE || acrossOrigin)) {
      for (const loc of feat.loc.parts) {
        seq.features.push({ primaryTag: feat.primaryTag, loc: { split: false, parts: [{ start: loc.start, end: loc.end, strand: loc.strand }] }, tags: { gene: [featName] } })
      }
      largeSplits.push(feat)
    }
  }

  const featArray = seq.features
  seq.features = []
  let e = 0
  while (e < featArray.length) {
    if (!opts.keepAll && isPolycistronicGene(featArray[e], foundOperons) && !isSingularGeneFeature(featArray[e], feats)) featArray[e].primaryTag = 'nicht_malen'
    // 1.1.1 circular: `splice ... if is_same_feature(...)` (sameSpanRemoval); 1.1.1 linear and this port (defect a): only the long join itself
    if (isSameFeature(featArray[e], largeSplits) && (mode === 'circular' && opts.sameSpanRemoval ? true : largeSplits.includes(featArray[e]))) {
      featArray.splice(e, 1)
      if (opts.checkEveryElement !== false) continue // defect c: the element that slid into place is checked too
    }
    e++
  }
  seq.features = featArray

  feats = seq.features
  const kept: ReadResult['kept'] = []
  const foundTypes: string[] = []
  for (const feature of feats) {
    const strand = bpStrand(feature.loc) ?? (opts.keepAll && feature.primaryTag !== '_operon_' ? feature.loc.parts[0]?.strand ?? 1 : undefined)
    const type = feature.primaryTag
    const name = nameOf(feature)
    if (type === 'source') continue
    if (strand === undefined) continue
    if (/gene/i.test(type) && seenTrnas.has(name)) continue
    foundTypes.push(type)
    kept.push({ feature, name, start: start(feature), end: end(feature), strand, type })
  }
  return { kept, foundTypes: [...new Set(foundTypes)] }
}

/**
 * ToolBox::trunc_with_features: the stretch start..end (1-based) of a sequence with the features that lie in it or overlap one of its
 * ends, shifted to the stretch's coordinates the way 1.1.1 does it (a feature cut at the right end ends at the stretch length MINUS ONE;
 * one cut at the left begins at 1; a feature that covers the whole stretch is left out). Features are taken from `seq` as they are after
 * the first _read_contents, since the Perl truncates the already processed sequence object.
 */
export function truncWithFeatures(seq: BpSeq, zoomStart: number, zoomEnd: number): BpSeq {
  // the stretch is linear: a part that ends at its last base is not a join across an origin
  const sub: BpSeq = { length: zoomEnd - zoomStart + 1, sequence: seq.sequence.slice(zoomStart - 1, zoomEnd), circular: false, features: [] }
  const s = zoomStart - 1
  const shiftSplit = (f: BpFeature, mapPart: (p: OgdrawPart) => OgdrawPart) => {
    const parts: OgdrawPart[] = []
    for (const p of f.loc.parts) {
      if (p.end <= s) continue
      parts.push(mapPart(p))
    }
    f.loc = { split: true, parts }
  }
  for (const f of seq.features) {
    if (/source/i.test(f.primaryTag)) continue
    if (!f.loc.parts.length) continue
    if (start(f) >= s && end(f) <= zoomEnd) {
      if (f.loc.split) shiftSplit(f, (p) => ({ start: p.start - s, end: p.end - s, strand: p.strand }))
      else { const p = f.loc.parts[0]; f.loc = { split: false, parts: [{ start: p.start - s, end: p.end - s, strand: p.strand }] } }
      sub.features.push(f)
    } else if (start(f) >= s && start(f) <= zoomEnd && end(f) >= zoomEnd) {
      if (f.loc.split) shiftSplit(f, (p) => ({ start: p.start - s, end: p.end > zoomEnd ? sub.length - 1 : p.end - s, strand: p.strand }))
      else { const p = f.loc.parts[0]; f.loc = { split: false, parts: [{ start: p.start - s, end: sub.length - 1, strand: p.strand }] } }
      sub.features.push(f)
    } else if (end(f) >= s && end(f) <= zoomEnd && start(f) <= s) {
      if (f.loc.split) shiftSplit(f, (p) => ({ start: p.start < s ? 1 : p.start - s, end: p.end - s, strand: p.strand }))
      else { const p = f.loc.parts[0]; f.loc = { split: false, parts: [{ start: 1, end: p.end - s, strand: p.strand }] } }
      sub.features.push(f)
    }
  }
  return sub
}
