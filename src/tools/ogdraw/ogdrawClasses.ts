// OGDRAW's feature classes (which annotation is drawn, in which colour, under which legend entry) and its naming rules, ported 1:1 from
// OGDRAW 1.1.1 (GeneMap::Plastome @drawable_features, GeneMap::Chondriome @drawable_features, GeneMap::Default @drawable_features,
// Plastome::_guess_organelle, _is_drawable_feature, _is_default_drawable_feature, _classify_feature, _extract_feature_name,
// _tidy_up_name). The `type` and `pattern` of a class are Perl regular expressions matched case-insensitively and unanchored, as OGDRAW
// matches them (`$type =~ /$class_type/i`); the ones in these tables mean the same in JavaScript.
import { translateCodon } from '../codon/geneticCode'
import type { Rgb } from './ogdrawModel'

export interface OgdrawClass { type: string; pattern: string; color: Rgb; fullname: string; drawflag: boolean }

const C = {
  WHITE: [255, 255, 255], RED: [255, 0, 0], ATP: [151, 190, 13], PSA: [0, 102, 44], PSB: [50, 137, 37], RBCL: [31, 161, 45],
  PET: [121, 156, 19], TRN: [22, 41, 131], ORF: [87, 185, 168], NDH: [255, 236, 0], CLP: [233, 93, 15], RRN: [226, 0, 26],
  RPO: [189, 18, 32], RPS: [219, 170, 115], RPL: [158, 119, 66], YCF: [255, 250, 208], ORI: [255, 128, 128], VIOLET: [171, 37, 157],
  SDH: [52, 211, 77], COB: [200, 250, 40], COX: [255, 180, 255],
} as const satisfies Record<string, Rgb>

const k = (type: string, pattern: string, color: Rgb, fullname: string, drawflag = true): OgdrawClass => ({ type, pattern, color, fullname, drawflag })

/** GeneMap::Plastome @drawable_features (chloroplast; also what the Linear map uses, see ogdrawLinear.ts). */
export const PLASTOME_CLASSES: readonly OgdrawClass[] = [
  k('gene', '^psa.*', C.PSA, 'photosystem I'),
  k('gene', '^psb.*', C.PSB, 'photosystem II'),
  k('gene', '^pet.*', C.PET, 'cytochrome b/f complex'),
  k('gene', '^atp.*', C.ATP, 'ATP synthase'),
  k('gene', '^ndh.*', C.NDH, 'NADH dehydrogenase'),
  k('gene', '^rbcl.*', C.RBCL, 'RubisCO large subunit'),
  k('gene', '^rpo.*', C.RPO, 'RNA polymerase'),
  k('gene', '^rps.*', C.RPS, 'ribosomal proteins (SSU)'),
  k('gene', '^rpl.*', C.RPL, 'ribosomal proteins (LSU)'),
  k('gene', '(^clp.*)|(^mat.*)', C.CLP, 'clpP, matK'),
  k('other', '.*', C.VIOLET, 'other genes'),
  k('gene', '^ycf.*', C.YCF, 'hypothetical chloroplast reading frames (ycf)'),
  k('CDS|gene', '^orf.*', C.ORF, 'ORFs'),
  k('tRNA', '.*', C.TRN, 'transfer RNAs'),
  k('rRNA', '.*', C.RRN, 'ribosomal RNAs'),
  k('rep_origin', '^ori.*', C.ORI, 'origin of replication'),
  k('intron', '.*', C.WHITE, 'introns'),
  k('_operon_', '.*', C.RED, 'polycistronic transcripts', false),
]

/** GeneMap::Chondriome @drawable_features (mitochondrion). */
export const CHONDRIOME_CLASSES: readonly OgdrawClass[] = [
  k('gene', '(^nad.*)|(^nd.*)', C.NDH, 'complex I (NADH dehydrogenase)'),
  k('gene', '^sdh.*', C.SDH, 'complex II (succinate dehydrogenase)'),
  k('gene', '^cob.*', C.COB, 'complex III (ubichinol cytochrome c reductase)'),
  k('gene', '^cox.*', C.COX, 'complex IV (cytochrome c oxidase)'),
  k('gene', '^atp.*', C.ATP, 'ATP synthase'),
  k('gene', '^ccb.*', C.PSB, 'cytochrome c biogenesis'),
  k('gene', '^rpo.*', C.RPO, 'RNA polymerase'),
  k('gene', '^rps.*', C.RPS, 'ribosomal proteins (SSU)'),
  k('gene', '^rpl.*', C.RPL, 'ribosomal proteins (LSU)'),
  k('gene', '(^clp.*)|(^mat.*)', C.CLP, 'maturases'),
  k('other', '.*', C.VIOLET, 'other genes'),
  k('gene', '^orf.*', C.ORF, 'ORFs'),
  k('tRNA', '.*', C.TRN, 'transfer RNAs'),
  k('rRNA', '.*', C.RRN, 'ribosomal RNAs'),
  k('rep_origin', '^ori.*', C.ORI, 'origin of replication'),
  k('intron', '.*', C.WHITE, 'introns'),
  k('_operon_', '.*', C.RED, 'polycistronic transcripts', false),
]

/** GeneMap::Default @drawable_features (neither chloroplast nor mitochondrion). */
export const DEFAULT_CLASSES: readonly OgdrawClass[] = [
  k('gene', '^rpo.*', C.RPO, 'RNA polymerase'),
  k('gene|CDS', '^rps.*', C.RPS, 'ribosomal proteins (SSU)'),
  k('gene', '^rpl.*', C.RPL, 'ribosomal proteins (LSU)'),
  k('tRNA', '.*', C.TRN, 'transfer RNAs'),
  k('rRNA', '.*', C.RRN, 'ribosomal RNAs'),
  k('rep_origin', '^ori.*', C.ORI, 'origin of replication'),
  k('intron', '.*', C.WHITE, 'introns'),
  k('other', '.*', C.VIOLET, 'other genes'),
  k('CDS|gene', '^orf.*', C.ORF, 'ORFs'),
  k('gene', '(^clp.*)|(^mat.*)', C.CLP, 'clpP, matK'),
  k('_operon_', '.*', C.RED, 'polycistronic transcripts'),
]

export type Organelle = 'chloroplast' | 'mitochondrial' | 'kinetoplast' | 'unknown'

/** Plastome::_guess_organelle on the DEFINITION line ('unknown' where the Perl returns FALSE). */
export function guessOrganelle(definition: string): Organelle {
  if (/chloropla|plastid/i.test(definition)) return 'chloroplast'
  if (/mitochond/i.test(definition)) return 'mitochondrial'
  if (/kinetoplas/i.test(definition)) return 'kinetoplast'
  return 'unknown'
}

/** Plastome::new: the class table for an organelle. */
export function classesFor(organelle: Organelle): readonly OgdrawClass[] {
  return organelle === 'chloroplast' ? PLASTOME_CLASSES : organelle === 'mitochondrial' ? CHONDRIOME_CLASSES : DEFAULT_CLASSES
}

const rxCache = new Map<string, RegExp>()
const rx = (p: string): RegExp => rxCache.get(p) ?? rxCache.set(p, new RegExp(p, 'i')).get(p)!

/** The fields of a feature-list entry the class rules read. */
export interface Classifiable { type: string; name: string }

/** _is_drawable_feature: the first class whose type and pattern match and whose drawflag is set; its colour. */
export function drawableClass(classes: readonly OgdrawClass[], f: Classifiable): OgdrawClass | null {
  for (const c of classes) if (rx(c.type).test(f.type) && rx(c.pattern).test(f.name) && c.drawflag) return c
  return null
}

/**
 * _is_default_drawable_feature: like drawableClass but against the BUILT-IN table of Plastome (or Chondriome for a mitochondrion), without
 * the drawflag, and only over as many entries as the map's own table has (the Perl loops over `$#{$self->{_drawableFeatures}}` while it
 * indexes the built-in table: for the Default table that is Plastome's first 11 classes).
 */
export function isDefaultDrawable(organelle: Organelle, ownCount: number, f: Classifiable): boolean {
  const table = organelle === 'mitochondrial' ? CHONDRIOME_CLASSES : PLASTOME_CLASSES
  for (let d = 0; d < ownCount && d < table.length; d++) {
    if (rx(table[d].type).test(f.type) && rx(table[d].pattern).test(f.name)) return true
  }
  return false
}

/** _extract_feature_name: an ORF note of a CDS, else the last gene, label, note, locus_tag or product value, else 'N/D'. */
export function extractFeatureName(type: string, q: Record<string, string[]>): string {
  if (type === 'CDS' && q.note?.length && q.gene?.length) {
    for (const note of q.note) if (/(^orf\s*\d+.*)/i.test(note)) return note
  }
  for (const key of ['gene', 'label', 'note', 'locus_tag', 'product']) {
    if (q[key]?.length) return q[key][q[key].length - 1]
  }
  return 'N/D'
}

const THREE_TO_ONE: Record<string, string> = {
  Ala: 'A', Cys: 'C', Asp: 'D', Glu: 'E', Phe: 'F', Gly: 'G', His: 'H', Ile: 'I', Lys: 'K', Leu: 'L', Met: 'M', Asn: 'N', Pro: 'P',
  Gln: 'Q', Arg: 'R', Ser: 'S', Thr: 'T', Val: 'V', Trp: 'W', Tyr: 'Y', '*': '*', fM: 'fM',
}

/** Plastome::_tidy_up_name (the --tidy option): unify rRNA and tRNA names. */
export function tidyUpName(input: string): string {
  let name = input
  name = name.replace(/^(.*)s ribosomal rna|^(.*) ribosomal rna/gi, (_m, a: string | undefined) => `rrn${a ?? ''}`)
  name = name.replace(/^(.*)(s).?r(r|d)na/gi, (_m, a: string) => `rrn${a}`)
  let m = /trna.(.{2,3}).?\((...)\)/i.exec(name)
  if (m) name = `trn${THREE_TO_ONE[m[1]] ?? ''}-${m[2].toUpperCase()}`
  m = /trn(.)\(([aAtTuUgGcC]{3})\)/i.exec(name)
  if (m) return `trn${m[1]}-${m[2].toUpperCase()}`
  // Perl m//g in scalar context: after a successful match the next m//g on the same string starts where it ended
  let from = 0
  const t = /trna.(...)/gi.exec(name)
  if (t) {
    if (!/trnA./.test(name)) return `trn${THREE_TO_ONE[t[1]] ?? ''}`
    from = t.index + t[0].length
  }
  const cr = /codon(s){0,1} recognized:\s*([\w]{3})/gi
  cr.lastIndex = from
  const c = cr.exec(name)
  if (c) {
    const display = c[2].toUpperCase()
    const codon = display.replace(/[URYKMSWBDHV]/g, (x) => 'TACGACACAAA'['URYKMSWBDHV'.indexOf(x)])
    name = `trn${translateCodon(codon)} -${display}`
  }
  return name
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Plasmid mode ("draw all chosen", not in OGDRAW): a class per GenBank feature type for every chosen annotation OGDRAW has no class for
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * Colour and legend text per feature type (key: the type in lower case). The colours avoid OGDRAW's own class colours (greens, yellows,
 * reds, browns, violet, teal, navy) and the common ones differ in LIGHTNESS as well as hue, so they stay apart for red-green colour-weak
 * readers (tested: ogdraw.test.ts).
 */
export const TYPE_CLASSES: Record<string, { color: Rgb; text: string }> = {
  cds: { color: [86, 180, 233], text: 'CDS' },
  promoter: { color: [0, 84, 147], text: 'promoter' },
  terminator: { color: [204, 121, 167], text: 'terminator' },
  misc_feature: { color: [214, 214, 214], text: 'miscellaneous feature' },
  primer_bind: { color: [40, 40, 40], text: 'primer binding site' },
  pcr_primer: { color: [40, 40, 40], text: 'primer binding site' },
  primer: { color: [40, 40, 40], text: 'primer binding site' },
  rbs: { color: [196, 186, 255], text: 'ribosome binding site' },
  regulatory: { color: [118, 86, 170], text: 'regulatory element' },
  enhancer: { color: [118, 86, 170], text: 'enhancer' },
  "5'utr": { color: [255, 214, 232], text: "5' UTR" },
  "3'utr": { color: [232, 140, 186], text: "3' UTR" },
  polya_signal: { color: [96, 32, 80], text: 'polyA signal' },
  protein_bind: { color: [40, 72, 96], text: 'protein binding site' },
  misc_rna: { color: [250, 186, 140], text: 'non-coding RNA' },
  ncrna: { color: [250, 186, 140], text: 'non-coding RNA' },
  mrna: { color: [200, 168, 104], text: 'mRNA' },
  exon: { color: [150, 150, 190], text: 'exon' },
  sig_peptide: { color: [164, 214, 240], text: 'signal peptide' },
  transit_peptide: { color: [164, 214, 240], text: 'transit peptide' },
  mat_peptide: { color: [30, 120, 190], text: 'mature peptide' },
  repeat_region: { color: [128, 128, 160], text: 'repeat region' },
  mobile_element: { color: [90, 60, 40], text: 'mobile element' },
  ltr: { color: [90, 60, 40], text: 'long terminal repeat' },
  misc_binding: { color: [40, 72, 96], text: 'binding site' },
  stem_loop: { color: [176, 140, 200], text: 'stem loop' },
}
/** Colours for types not in the table, in order of first appearance on the map. */
const FALLBACK: Rgb[] = [[178, 150, 210], [222, 222, 150], [150, 172, 192], [232, 192, 150], [110, 110, 140], [240, 240, 240]]

/** The class a chosen annotation gets in plasmid mode when OGDRAW has none: its type's colour and legend text. */
export function typeClass(type: string, seen: Map<string, OgdrawClass>): OgdrawClass {
  const key = type.toLowerCase()
  const hit = seen.get(key)
  if (hit) return hit
  const known = TYPE_CLASSES[key]
  const others = [...seen.keys()].filter((t) => !TYPE_CLASSES[t]).length
  const c: OgdrawClass = known
    ? { type, pattern: '.*', color: known.color, fullname: known.text, drawflag: true }
    : { type, pattern: '.*', color: FALLBACK[others % FALLBACK.length], fullname: type.replace(/_/g, ' '), drawflag: true }
  seen.set(key, c)
  return c
}

/**
 * The class of an annotation on a map: OGDRAW's own class. In plasmid mode, where OGDRAW has none: a CDS or exon whose NAME matches one
 * of OGDRAW's named gene classes gets that class (OGDRAW's tables ask for type gene, but the window's default choice on a plastome is the
 * CDS; 'other genes' stays for features of type gene, as in OGDRAW); an origin of replication not named ori* gets OGDRAW's origin class
 * (one legend row "origin of replication"); anything else its type's class.
 */
/** A colour class chosen per annotation in the Linear map window (its Colour column), keyed by `colourKey(type, name)`: the name alone
 *  is not enough (pDC134's promoter and CDS are both "bla"; keyed by name, the CDS's class took the promoter's, measured 24.11.2026). */
export type ColourByName = Readonly<Record<string, { color: Rgb; text: string }>>
export const colourKey = (type: string, name: string): string => `${type.toLowerCase()}\t${name}`

export function makeClassifier(classes: readonly OgdrawClass[], plasmid: boolean, colourByName?: ColourByName): { classify: (f: Classifiable) => OgdrawClass | null; typeRows: Map<string, OgdrawClass> } {
  const typeRows = new Map<string, OgdrawClass>()
  const ori = classes.find((c) => c.type === 'rep_origin')
  // the window's Colour column (24.11.2026: the colour column for OGDRAW too): one class, colour and legend row per chosen colour
  const chosenColour = (f: Classifiable): OgdrawClass | null => {
    const c = plasmid ? colourByName?.[colourKey(f.type, f.name)] : undefined
    if (!c) return null
    const key = `colour:${c.text}`
    const hit = typeRows.get(key)
    if (hit) return hit
    const made: OgdrawClass = { type: 'colour class', pattern: '.*', color: c.color, fullname: c.text, drawflag: true }
    typeRows.set(key, made)
    return made
  }
  const classify = (f: Classifiable): OgdrawClass | null => {
    if (/^(source|nicht_malen|_operon_)$/.test(f.type)) return plasmid ? null : drawableClass(classes, f)
    // a plasmid (OGDRAW's Default table): the colour chosen in the window wins over the Default table's few classes
    if (classes === DEFAULT_CLASSES) { const mine = chosenColour(f); if (mine) return mine }
    const own = drawableClass(classes, f)
    if (own || !plasmid) return own
    if (/^(CDS|exon)$/i.test(f.type)) {
      const asGene = classes.find((c) => c.type !== 'other' && c.pattern !== '.*' && c.drawflag && rx(c.type).test('gene') && rx(c.pattern).test(f.name))
      if (asGene) return asGene
      // on an organelle genome a protein-coding gene that matches no named class is one of OGDRAW's "other genes" (violet), as the
      // gene feature it stands for would be (accD, cemA, ccsA on a plastome); on a plasmid (Default table) it keeps the CDS colour
      const other = classes !== DEFAULT_CLASSES ? classes.find((c) => c.type === 'other' && c.drawflag) : undefined
      if (other && /^CDS$/i.test(f.type)) return other
    }
    // an organelle genome: what OGDRAW's classes do not take, the window's colour does (promoters, terminators, markers ...)
    const mine = chosenColour(f)
    if (mine) return mine
    if (ori && /^rep_origin$/i.test(f.type)) return ori
    return typeClass(f.type, typeRows)
  }
  return { classify, typeRows }
}
