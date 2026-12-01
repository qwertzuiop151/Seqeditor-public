// An OVERHANG SYSTEM is data, like a custom enzyme: the enzyme it is cut with and the NAMES of its
// overhangs (A to G in GreenGate). The assembly itself never reads a system (assemble.ts finds the
// order from the overhang sequences alone); a system only gives the window its enzyme and its names,
// so any single-enzyme Golden Gate grammar is one more entry, added by the user, not a code change.
// Besides the enzyme and the overhangs a system holds its PLACEHOLDER GENES: the counter-selection genes
// of the empty vectors of that system, whose slots are hidden from the list (counterSelection.ts).
//
// GreenGate ships as the first standard entry (2026-10-22). Its overhangs are read from
// Lampropoulos et al. 2013, Fig. 2B (A-G) and the Fig. 4 legend (H = TAGG), and agree letter for
// letter with the BsaI digests of the 56 kit plasmids.
import { readJSON, writeJSON, readString, writeString } from '../../util/localStore'
import { revComp } from '../../util/dna'
import { COUNTER_SELECTION_MARKERS, LACZ_ALPHA_MARKER, SFGFP_MARKER, SPIS_PINK_MARKER, normalizeMarker, type CounterSelectionMarker } from './counterSelection'

export interface OverhangEntry {
  /** Bases, upper case, in top-strand sense. */
  seq: string
  name: string
}

export interface OverhangSystem {
  id: string
  name: string
  /** Enzyme name or alias, resolved against the enzyme database when the window runs. */
  enzyme: string
  overhangs: OverhangEntry[]
  /**
   * Genes whose presence in a slot marks an empty vector. Missing = ccdB and sacB (what most kits use);
   * an empty list = none, so nothing is hidden.
   */
  placeholders?: CounterSelectionMarker[]
  /** Shipped with the app. Editable like any other; the stored edit overrides the shipped entry and can be dropped again. */
  builtIn?: boolean
}

/** The placeholder genes in force for a system. */
export const placeholdersOf = (system: OverhangSystem | undefined): readonly CounterSelectionMarker[] => system?.placeholders ?? COUNTER_SELECTION_MARKERS

export const GREENGATE_SYSTEM: OverhangSystem = {
  id: 'greengate',
  name: 'GreenGate',
  enzyme: 'BsaI',
  builtIn: true,
  placeholders: COUNTER_SELECTION_MARKERS,
  overhangs: [
    { seq: 'ACCT', name: 'A' },
    { seq: 'AACA', name: 'B' },
    { seq: 'GGCT', name: 'C' },
    { seq: 'TCAG', name: 'D' },
    { seq: 'CTGC', name: 'E' },
    { seq: 'ACTA', name: 'F' },
    { seq: 'GTAT', name: 'G' },
    { seq: 'TAGG', name: 'H' },
  ],
}

/**
 * The standard Type IIS syntax for plants (Patron et al. 2015, New Phytologist 208:13, Fig. 3): twelve fusion sites, from
 * the distal promoter (GGAG) to the terminator (CGCT), assembled with BsaI. AGCC and AGGT are the alternative sites at
 * the CDS1/CDS2 boundary (alanine or glycine). It is the syntax of MoClo (Weber et al. 2011, Engler et al. 2014) and
 * GoldenBraid 2.0 for level 0 to level 1, so the sites carry no names of their own: the paper prints the bases.
 * Checked against all 95 plasmids of the MoClo Plant Parts kit (Addgene sequences): every site-free BsaI fragment has both
 * its overhangs among these twelve (dev/golden-gate/moclo-plant-registry-census-probe.mjs). The placeholder is the
 * lacZ-alpha of the MoClo vectors.
 */
export const GOLDEN_GATE_SYSTEM: OverhangSystem = {
  id: 'goldengate',
  name: 'Golden Gate (common syntax)',
  enzyme: 'BsaI',
  builtIn: true,
  placeholders: [LACZ_ALPHA_MARKER],
  overhangs: ['GGAG', 'TGAC', 'TCCC', 'TACT', 'CCAT', 'AATG', 'AGCC', 'AGGT', 'TTCG', 'GCTT', 'GGTA', 'CGCT'].map((seq) => ({ seq, name: '' })),
}

/**
 * GreenBraid, the stacking method of GreenGate 2.0 (Piepers et al. 2023, PLoS ONE 18:e0290097), level 1 to level 2: PaqCI (the lab's name for the AarI of the app) cuts two level 1 units out of their Z vectors,
 * one from ACCT to GTCA (unit 1) and one from GTCA to GTAT (unit 2), and ligates them into a level 2 destination vector (Y), whose backbone runs from GTAT back to ACCT. The overhangs are the ones that
 * the sequences of the 12 kit vectors and of the lab's units and acceptors give (A = ACCT and G = GTAT are the overhangs of GreenGate, GB = GTCA is new); the text of the paper prints another sequence for
 * G, which none of them carries. The names are those of the lab's files. The placeholders are the dropout genes of the two vector families: an empty Z or Y vector is no part.
 */
export const GREENBRAID_SYSTEM: OverhangSystem = {
  id: 'greenbraid',
  name: 'GreenBraid level 1 to 2',
  enzyme: 'PaqCI',
  builtIn: true,
  placeholders: [SPIS_PINK_MARKER, SFGFP_MARKER],
  overhangs: [
    { seq: 'ACCT', name: 'A' },
    { seq: 'GTCA', name: 'GB' },
    { seq: 'GTAT', name: 'G' },
  ],
}

export const BUILT_IN_SYSTEMS: OverhangSystem[] = [GREENGATE_SYSTEM, GOLDEN_GATE_SYSTEM, GREENBRAID_SYSTEM]

export const SYSTEMS_KEY = 'seqeditor.overhangSystems.v1'
const SELECTED_KEY = 'seqeditor.overhangSystems.selected.v1'
export const SYSTEMS_CHANGED_EVENT = 'seqeditor:overhang-systems-changed'

/** Bases only, upper case; what an overhang cell may hold. */
export function cleanOverhang(s: string): string {
  return s.toUpperCase().replace(/U/g, 'T').replace(/[^ACGT]/g, '')
}

/**
 * Of the overhangs found in the folders, the ones that become rows of a system (whole-app review stage 2, gg-06): bases only, and none that is a row already. A system holds
 * `cleanOverhang(seq)`, so an overhang with an ambiguity code (a plasmid whose file has an unknown base there) would be shown in a row as it reads and stored as another,
 * shorter overhang. It is not one a system can name or match, so it is not offered.
 */
export function overhangRowsToAdd(found: readonly string[], have: ReadonlySet<string>): string[] {
  return found.filter((o) => o !== '' && cleanOverhang(o) === o && !have.has(o))
}

/** A system as the store may hold it: anything unusable is dropped, never repaired by guessing. */
export function normalizeSystem(raw: unknown): OverhangSystem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id.trim() : ''
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  const enzyme = typeof r.enzyme === 'string' ? r.enzyme.trim() : ''
  if (!id || !name || !enzyme || !Array.isArray(r.overhangs)) return null
  const seen = new Set<string>()
  const overhangs: OverhangEntry[] = []
  for (const o of r.overhangs) {
    const e = o as Record<string, unknown>
    const seq = cleanOverhang(String(e?.seq ?? ''))
    if (!seq || seen.has(seq)) continue
    seen.add(seq)
    overhangs.push({ seq, name: String(e?.name ?? '').trim() })
  }
  const out: OverhangSystem = { id, name, enzyme, overhangs }
  if (Array.isArray(r.placeholders)) {
    const seenNames = new Set<string>()
    out.placeholders = r.placeholders
      .map(normalizeMarker)
      .filter((m): m is CounterSelectionMarker => m !== null && !seenNames.has(m.name.toLowerCase()) && !!seenNames.add(m.name.toLowerCase()))
  }
  return out
}

export function getUserSystems(): OverhangSystem[] {
  const stored = readJSON<unknown>(SYSTEMS_KEY, [])
  if (!Array.isArray(stored)) return []
  return stored.map(normalizeSystem).filter((s): s is OverhangSystem => s !== null)
}

/**
 * Built-in systems first, then the user's own. A stored entry with a built-in id is the user's EDIT of that
 * system: it replaces the shipped one (still marked built-in) until it is reset.
 */
export function getAllSystems(): OverhangSystem[] {
  const stored = getUserSystems()
  const edited = new Map(stored.map((s) => [s.id, s]))
  const builtIds = new Set(BUILT_IN_SYSTEMS.map((s) => s.id))
  return [...BUILT_IN_SYSTEMS.map((b) => (edited.has(b.id) ? { ...edited.get(b.id)!, builtIn: true } : b)), ...stored.filter((s) => !builtIds.has(s.id))]
}

/** Has the user changed this shipped system? */
export const isEditedBuiltIn = (id: string): boolean => BUILT_IN_SYSTEMS.some((b) => b.id === id) && getUserSystems().some((s) => s.id === id)

function announce() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SYSTEMS_CHANGED_EVENT))
}

/**
 * Tell `listener` whenever the stored systems or the chosen system change (every write of `saveUserSystem`, `deleteUserSystem` and `setSelectedSystemId`, from whichever window of
 * the page); returns the way to stop. The shape React's useSyncExternalStore takes, with `getSelectedSystemId` as the value.
 */
export function subscribeToSystems(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(SYSTEMS_CHANGED_EVENT, listener)
  return () => window.removeEventListener(SYSTEMS_CHANGED_EVENT, listener)
}

export function saveUserSystem(system: OverhangSystem): void {
  const clean = normalizeSystem(system)
  if (!clean) return
  const others = getUserSystems().filter((s) => s.id !== clean.id)
  writeJSON(SYSTEMS_KEY, [...others, clean])
  announce()
}

export function deleteUserSystem(id: string): void {
  writeJSON(
    SYSTEMS_KEY,
    getUserSystems().filter((s) => s.id !== id),
  )
  announce()
}

export function newSystemId(): string {
  return `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/**
 * The name proposed for a system the user starts: "System 1", "System 2" ..., the smallest number that no system of the list carries yet (names are compared without regard to case
 * or the white space around them). The editor opens with it selected, and a name that is emptied falls back to it.
 */
export function nextSystemName(systems: readonly Pick<OverhangSystem, 'name'>[]): string {
  const used = new Set(systems.map((s) => s.name.trim().toLowerCase()))
  let n = 1
  while (used.has(`system ${n}`)) n++
  return `System ${n}`
}

/** A system the user starts: the proposed name, the enzyme of the system on screen (BsaI where there is none), no overhang yet and the usual placeholder genes. Not stored until it is saved. */
export function newSystemDraft(systems: readonly OverhangSystem[], enzyme: string | undefined): OverhangSystem {
  return { id: newSystemId(), name: nextSystemName(systems), enzyme: enzyme ?? 'BsaI', overhangs: [], placeholders: [...COUNTER_SELECTION_MARKERS] }
}

/** A system as a new one of its own: a new id and "<name> (copy)", never built in. Not stored until it is saved. */
export function copyOfSystem(system: OverhangSystem): OverhangSystem {
  return { ...system, id: newSystemId(), name: `${system.name} (copy)`, builtIn: false }
}

export function getSelectedSystemId(): string {
  return readString(SELECTED_KEY, GREENGATE_SYSTEM.id)
}

export function setSelectedSystemId(id: string): void {
  writeString(SELECTED_KEY, id)
  announce()
}

/** Overhang -> its position in the system, for orienting and starting a product. */
export function overhangOrder(system: OverhangSystem | undefined): Map<string, number> {
  const m = new Map<string, number>()
  system?.overhangs.forEach((o, i) => m.set(o.seq, i))
  return m
}

/**
 * The name to show for an overhang: the system's name for it, the name followed by "(rc)" where
 * only its reverse complement is named (a part stored the other way round), else the bases.
 */
export function overhangLabel(system: OverhangSystem | undefined, seq: string): string {
  const direct = system?.overhangs.find((o) => o.seq === seq)
  if (direct) return direct.name || seq
  const rc = system?.overhangs.find((o) => o.seq === revComp(seq))
  if (rc) return `${rc.name || rc.seq} (rc)`
  return seq
}
