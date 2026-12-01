// A SLOT THAT HOLDS A COUNTER-SELECTION GENE IS A PLACEHOLDER, NOT A PART.
//
// The empty entry vectors of a kit (pGGA000 ... pGGN000 in GreenGate) carry a toxic or visible marker
// where a module goes, so that only a clone that lost it grows. They are there to MAKE level-0 plasmids
// and never belong in an assembly, yet their slot is a site-free fragment with a perfectly valid
// overhang pair, so the window offered them in every list and every suggestion (seen 2026-10-22).
//
// Recognised from the sequence alone, as PROTEIN: a codon-modified copy (the lab re-codes genes for
// plastid expression) still carries the same peptide, and an unannotated plasmid is found as well as an
// annotated one. A slot counts when at least half of the reference's 20-residue windows occur in any
// of its six frames.
//
// MEASURED before it was built, on the 143 site-free fragments of the 180
// plasmids of a GreenGate kit corpus: ccdB hits exactly the 10 empty vectors (A000-F000,
// H000, I000, M000, N000; every hit full length, 82 of 82 windows), sacB hits the 4 lab placeholders
// (pJF1276, pJF1277 partial, pJF1280, pJF1281), nothing else. Gate:
// dev/golden-gate/empty-vector-census-pgg-corpus.mjs.
//
// NOT used, measured and rejected: "the same interior in several slots" (finds every empty vector but
// also real modules stored twice, pGGE005/pJF1353, pJF1265/pJF1352, pJF1272/pJF1292).
//
// WHICH GENES COUNT IS A SETTING OF THE OVERHANG SYSTEM (2026-10-22: the placeholder genes of
// the empty vectors differ between systems and are to be chosen there). The two below are the default
// of a system that names none; any other gene (amilCP, sfGFP, spisPink, lacZ-alpha ...) is added to a
// system from an annotated CDS of the folders (`markerFromFolder`) and stored with the system as its
// protein, so it keeps working without the folder.
import { translate } from '../codon/geneticCode'
import { revComp } from '../../util/dna'
import { idOfFile, type SearchRecord } from '../../search/librarySearch'
import { circSlice } from '../../util/circular'

export interface CounterSelectionMarker {
  name: string
  /** Protein, from the annotated CDS of a kit plasmid. */
  protein: string
}

export const COUNTER_SELECTION_MARKERS: CounterSelectionMarker[] = [
  // E. coli ccdB, 101 aa; read from the annotated CDS of pGGA000 (GreenGate kit).
  { name: 'ccdB', protein: 'MQFKVYTYKRESRYRLFVDVQSDIIDTPGRRMVIPLASARLLSDKVSRELYPVVHIGDESWRMMTTDMASVPVSVIGEEVADLSHRENDIKNAINLMFWGI' },
  // B. subtilis sacB, 473 aa; read from the annotated CDS of pJF1280.
  { name: 'sacB', protein: 'MNIKKFAKQATVLTFTTALLAGGATQAFAKETNQKPYKETYGISHITRHDMLQIPEQQKNEKYQVPEFDSSTIKNISSAKGLDVWDSWPLQNADGTVANYHGYHIVFALAGDPKNADDTSIYMFYQKVGETSIDSWKNAGRVFKDSDKFDANDSILKDQTQEWSGSATFTSDGKIRLFYTDFSGKHYGKQTLTTAQVNVSASDSSLNINGVEDYKSIFDGDGKTYQNVQQFIDEGNYSSGDNHTLRDPHYVEDKGHKYLVFEANTGTEDGYQGEESLFNKAYYGKSTSFFRQESQKLLQSDKKRTAELANGALGMIELNDDYTLKKVMKPLIASNTVTDEIERANVFKMNGKWYLFTDSRGSKMTIDGITSNDIYMLGYVSNSLTGPYKPLNKTGLVLKMDLDPNDVTFTYSHFAVPQAKGNNVVITSYMTNRGFYADKQSTFAPSFLLNIKGKKTSVVKDSILEQGQLTVNK' },
]

/**
 * lacZ-alpha, the blue/white marker of the MoClo vectors (Weber et al. 2011: every level 0 destination vector and every
 * level 1 destination vector carries one). The protein is read from the lacZ feature of the level 1 acceptor pICH47732
 * (frame 0, from MTMITPS up to the residue before the sequence leaves the pUC19 lacZ-alpha), 78 aa. The lab kit's own
 * lacZ-alpha CDS (89 aa) shares its C-terminal 20-residue windows, so a folder of either kit finds it.
 */
export const LACZ_ALPHA_MARKER: CounterSelectionMarker = {
  name: 'lacZ alpha',
  protein: 'MTMITPSLHACRSTLEDPRVPSSNSLAVVLQRRDWENPGVTQLNRLAAHPPFASWRNSEEARTDRPSQQLRSLNGEWR',
}

/**
 * The two dropout genes of the GreenBraid destination vectors (Piepers et al. 2023, PLoS ONE 18:e0290097): spisPink in the level 1 vectors (Z), superfolder GFP in the level 2 vectors (Y). The stuffer of an
 * empty vector carries its gene, so under the enzyme of the next step it is a fragment of the right ends that is no part (counterSelection.ts hides it). The proteins are read from the annotated CDS of the
 * lab's copies of pMP116 (spisCP a.k.a. spisPink, 224 aa) and pMP118 (superfolder green fluorescent protein, 238 aa), 01.12.2026.
 */
export const SPIS_PINK_MARKER: CounterSelectionMarker = {
  name: 'spisPink',
  protein: 'MSHSKQALADTMKMTWLMEGSVNGHAFTIEGEGTGKPYEGKQSGTFRVTKGGPLPFAFDIVAPTLKYGFKCFMKYPADIPDYFKLAFPEGLTYDRKIAFEDGGCATATVEMSLKGNTLVHKTNFQGGNFPIDGPVMQKRTLGWEPTSEKMTPCDGIIKGDTIMYLMVEGGKTLKCRYENNYRANKPVLMPPSHFVDLRLTRTNLDKEGLAFKLEEYAVARVLEV',
}
export const SFGFP_MARKER: CounterSelectionMarker = {
  name: 'sfGFP',
  protein: 'MRKGEELFTGVVPILVELDGDVNGHKFSVRGEGEGDATNGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFARYPDHMKQHDFFKSAMPEGYVQERTISFKDDGYYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNFNSHNVYITADKQKNGIKANFKIRHNVEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSVLSKDPNEKRDHMVLLEFVTAAGITHGMDELYK',
}

const WINDOW = 20
/** Share of a marker's windows that must be present. */
const MIN_SHARE = 0.5
/** A placeholder slot is short; a fragment this long is a backbone and is not translated. */
export const MAX_SLOT_BP = 20_000

const windowsOf = (protein: string): string[] => {
  const out: string[] = []
  for (let i = 0; i + WINDOW <= protein.length; i++) out.push(protein.slice(i, i + WINDOW))
  return out
}

// One window list per protein: a slot is tested against the same few markers thousands of times.
const windowCache = new Map<string, string[]>()
const windowsFor = (protein: string): string[] => {
  let w = windowCache.get(protein)
  if (!w) windowCache.set(protein, (w = windowsOf(protein)))
  return w
}

/** A marker the way a store may hold it: a name and a protein of at least one window, letters only. */
export function normalizeMarker(raw: unknown): CounterSelectionMarker | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  const protein = typeof r.protein === 'string' ? r.protein.toUpperCase().replace(/[^A-Z]/g, '') : ''
  return name && protein.length >= WINDOW ? { name, protein } : null
}

function sixFrames(dna: string): string[] {
  const out: string[] = []
  for (const strand of [dna, revComp(dna)]) for (let f = 0; f < 3; f++) out.push(translate(strand.slice(f)))
  return out
}

/** Names of the counter-selection markers carried by `dna` (either strand), [] for an ordinary part. */
export function counterSelectionIn(dna: string, markers: readonly CounterSelectionMarker[] = COUNTER_SELECTION_MARKERS): string[] {
  if (!markers.length || dna.length < WINDOW * 3 || dna.length > MAX_SLOT_BP) return []
  const frames = sixFrames(dna.toUpperCase())
  const found: string[] = []
  for (const m of markers) {
    const windows = windowsFor(m.protein)
    const need = windows.length * MIN_SHARE
    const present = new Set<string>()
    // Stops as soon as the verdict is decided: enough windows found, or too few left to reach the share. Same answer as testing them all.
    let decided = present.size >= need
    for (let i = 0; i < windows.length && !decided; i++) {
      const w = windows[i]
      if (!present.has(w) && frames.some((p) => p.includes(w))) present.add(w)
      decided = present.size >= need || present.size + (windows.length - 1 - i) < need
    }
    if (present.size >= need) found.push(m.name)
  }
  return found
}

/** The longest CDS worth offering as a marker: anything longer is a whole operon or a mis-annotation. */
const MAX_MARKER_AA = 2000

/** The protein of an annotated CDS (either strand, origin-spanning allowed), or '' where it does not translate cleanly. */
export function proteinOfCds(rec: SearchRecord, f: SearchRecord['features'][number]): string {
  const n = rec.sequence.length
  const len = f.end >= f.start ? f.end - f.start + 1 : n - f.start + f.end + 1
  if (len < WINDOW * 3 || len > MAX_MARKER_AA * 3) return ''
  const slice = circSlice(rec.sequence, f.start, len).toUpperCase()
  const protein = translate(f.strand === -1 ? revComp(slice) : slice).replace(/\*$/, '')
  return protein.length >= WINDOW && !protein.includes('*') && !/X/.test(protein) ? protein : ''
}

export interface CdsName {
  name: string
  /** Plasmids of the folders that carry a CDS of this name. */
  plasmids: number
}

/** The CDS names the folders carry, most widespread first: what a system's placeholder genes are picked from. */
export function cdsNamesIn(records: readonly SearchRecord[]): CdsName[] {
  const seen = new Map<string, Set<string>>()
  for (const rec of records) {
    for (const f of rec.features) {
      if (f.type.toLowerCase() !== 'cds') continue
      const name = f.name.trim()
      if (!name) continue
      let set = seen.get(name)
      if (!set) seen.set(name, (set = new Set()))
      set.add(idOfFile(rec.folderIdx, rec.rel))
    }
  }
  return [...seen.entries()].map(([name, set]) => ({ name, plasmids: set.size })).sort((a, b) => b.plasmids - a.plasmids || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
}

/**
 * The spelling of the annotation that `typed` names, as the folders write it: case does not matter ("amilcp" finds "amilCP"), and an annotation of any type but the source
 * counts (a kit may call the gene a "Reporter"; `markerFromFolder` takes it when it translates cleanly). Where the folders write the name in several ways, the spelling typed
 * if it is one of them, else the one most plasmids use. null where no annotation has this name.
 */
export function annotationNameLike(records: readonly SearchRecord[], typed: string): string | null {
  const wanted = typed.trim()
  if (!wanted) return null
  const bySpelling = new Map<string, Set<string>>()
  for (const rec of records) {
    for (const f of rec.features) {
      const name = f.name.trim()
      if (f.type.toLowerCase() === 'source' || name.toLowerCase() !== wanted.toLowerCase()) continue
      let plasmids = bySpelling.get(name)
      if (!plasmids) bySpelling.set(name, (plasmids = new Set()))
      plasmids.add(idOfFile(rec.folderIdx, rec.rel))
    }
  }
  if (bySpelling.has(wanted)) return wanted
  return [...bySpelling.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))[0]?.[0] ?? null
}

/** A gene the system lists, or the name of the annotation to read a gene from in the folders. */
export type TypedGene = { listed: CounterSelectionMarker } | { name: string }

/**
 * What Enter in the placeholder-gene field adds for the text typed (whole-app review stage 2, gg-05 and EXTRA-1): the gene of the system that has this name, case aside (it is
 * listed, so it is not added a second time, and no folder is needed for it); else the annotation of the folders whose name is the text typed in full, case aside; else the first
 * suggestion (the commonest CDS whose name contains the text); else the text itself, which nothing in the folders carries.
 */
export function resolveTypedGene(typed: string, genes: readonly CounterSelectionMarker[], records: readonly SearchRecord[] | undefined, topSuggestion: string | undefined): TypedGene {
  const text = typed.trim()
  const listed = genes.find((g) => g.name.toLowerCase() === text.toLowerCase())
  if (listed) return { listed }
  return { name: (records && annotationNameLike(records, text)) ?? topSuggestion ?? text }
}

/** The list of a system's placeholder genes with `marker` in it: once, whatever the case of its name (the list is de-duplicated that way when it is stored). */
export function withMarker(genes: CounterSelectionMarker[], marker: CounterSelectionMarker): CounterSelectionMarker[] {
  return genes.some((g) => g.name.toLowerCase() === marker.name.toLowerCase()) ? genes : [...genes, marker]
}

/**
 * The marker for the annotation called `name`, read from the folders. Several plasmids may carry the gene with
 * small differences (a re-coded copy, a tag), so the protein shared by most of them is taken, the longest
 * on a tie. A CDS is read as it stands; an annotation of another type (a kit may call the gene a "Reporter") counts
 * only when it translates from a start codon to the end without a stop. null when nothing of that name qualifies.
 */
export function markerFromFolder(records: readonly SearchRecord[], name: string): CounterSelectionMarker | null {
  const count = new Map<string, number>()
  for (const rec of records) {
    for (const f of rec.features) {
      const type = f.type.toLowerCase()
      if (type === 'source' || f.name.trim() !== name) continue
      const protein = proteinOfCds(rec, f)
      if (!protein || (type !== 'cds' && !protein.startsWith('M'))) continue
      count.set(protein, (count.get(protein) ?? 0) + 1)
    }
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0]
  return best ? { name, protein: best[0] } : null
}
