// The parts the user has collected for a custom assembly: stretches taken from maps (a selection, a feature), each with the annotations of its source.
// One shared list for the whole session (the "Custom cloning" window shows it, every map adds to it) kept in localStorage
// so a restart does not lose it. The ORDER is the order of the parts in the finished circle.
//
// A part taken from a map remembers the construct it was cut out of: that construct is the molecule the PCR runs on, so the primers
// are checked against ALL of it (a primer unique inside a 300 bp part may bind three times in the 9 kb plasmid). The source
// sequences are stored once each, in a key of their own, so a quota failure on them cannot cost the list itself.
import { readJSON, writeJSON } from '../../util/localStore'
import { readRememberedAnnotateSetting, writeRememberedAnnotateSetting } from '../../ui/rememberedAnnotateSetting'
import { revComp } from '../../util/dna'
import type { MadeBy, PartTemplate } from './cloningTypes'
import { reversedAnnotations, type PartAnnotation } from './partAnnotations'
import { mod } from '../../util/circular'
import { movedTo } from './partsRingModel'

export interface AssemblyPart {
  id: string
  name: string
  /** Upper case bases. */
  sequence: string
  /** Where it came from, for the list ("pDC070: 120-980"). */
  source: string
  /** The construct it was taken from (the PCR template), when it came from a map. */
  template?: PartTemplate
  /** The part was turned round (reverse complement) after it was taken: the bases and the template are the reverse strand of what the map shows. */
  reversed?: boolean
  /** The features and primers of the source that lie in the part, relative to its first base (kept, so that the finished construct annotates what the original did). */
  annotations?: PartAnnotation[]
  /** No feature named after the part is written into the finished construct: the annotation of the part's source stands for it (a block of a design that was marked so). */
  unmarked?: boolean
  /** How the part is made when not by PCR on its template: annealed oligos or overlap extension (shortParts.ts says where each applies). Absent = PCR. */
  madeBy?: MadeBy
}

/** A part as it is STORED: what the list keeps in the browser's storage and what a saved Custom cloning window (`.seqcloning`) holds, both written and read by `storedFormOf` / `partsOfStoredForm`. */
export interface StoredPart {
  id: string
  name: string
  sequence: string
  source: string
  rev?: boolean
  an?: PartAnnotation[]
  um?: boolean
  /** How the part is made, where not by PCR (`AssemblyPart.madeBy`). */
  mb?: MadeBy
  /** Key into the stored sources, the part's start in that source, and whether the source is circular. */
  tk?: string
  ts?: number
  tc?: boolean
}

/** The source constructs of a stored list, each ONCE under its key (`sourceKey`). */
export type StoredSources = Record<string, { sequence: string; circular: boolean; name?: string; genbank?: string }>

const KEY = 'seqeditor.assembly.parts.v1'
const SOURCES_KEY = 'seqeditor.assembly.sources.v1'
/** The name of the list (the design it came from), kept beside it; empty where the list has none. */
const NAME_KEY = 'seqeditor.assembly.name.v1'
/** Whether the list writes its parts as features named after them (the setting of the whole list, "Annotate parts"), kept beside it; absent = on. */
const ANNOTATE_KEY = 'seqeditor.assembly.annotate.v1'
export const ASSEMBLY_PARTS_CHANGED_EVENT = 'seqeditor:assembly-parts-changed'
/** Asks the Workspace to open the Custom cloning window if it is not open (sent by every "Add to Custom cloning"; an open window is left where it is). */
export const OPEN_CUSTOM_CLONING_EVENT = 'seqeditor:open-custom-cloning'
/** The longest source construct that is kept as a PCR template (a genome of a few hundred kb is a normal source; beyond a megabase the list would not fit the browser's storage). */
export const MAX_TEMPLATE_BASES = 1_000_000
/** The longest source whose whole record (GenBank text with its annotations) is kept with its parts: a plasmid or a few hundred kb; a larger genome keeps its bases only, and its source window shows the bases. */
export const MAX_STORED_RECORD_BASES = 300_000

let cache: AssemblyPart[] | null = null
let nameCache: string | null = null
let annotateCache: boolean | null = null
let sources: StoredSources = {}
let counter = 0

/**
 * A short key for a source: its length and a 32-bit hash of its bases, so one construct cut into five parts is stored once, and its topology: the same bases taken once from a circular
 * document and once from a linear one are two sources (one flag per key, so the second part used to change the first one's after a restart). A circular source keeps the key it always had.
 */
export function sourceKey(sequence: string, circular = true): string {
  let h = 2166136261
  for (let i = 0; i < sequence.length; i++) h = Math.imul(h ^ sequence.charCodeAt(i), 16777619) >>> 0
  return `${sequence.length}:${h.toString(36)}${circular ? '' : ':linear'}`
}

/**
 * The parts a stored list stands for, with each part's source construct taken from `stash` by its key: the ONE reading of the stored form, used by the list (browser storage) and by a
 * saved Custom cloning window (`cloningDocument.ts`), so that a field of a part that travels in one travels in the other. An entry that is no part is left out.
 */
export function partsOfStoredForm(stored: unknown, stash: StoredSources): AssemblyPart[] {
  return Array.isArray(stored)
    ? stored
        .filter((p): p is StoredPart => !!p && typeof p === 'object' && typeof (p as StoredPart).sequence === 'string' && typeof (p as StoredPart).name === 'string')
        .map((p): AssemblyPart => {
          const src = p.tk ? stash[p.tk] : undefined
          return {
            id: String(p.id),
            name: p.name,
            sequence: p.sequence.toUpperCase(),
            source: String(p.source ?? ''),
            reversed: p.rev ? true : undefined,
            annotations: Array.isArray(p.an) ? p.an : undefined,
            unmarked: p.um ? true : undefined,
            madeBy: p.mb === 'annealed' || p.mb === 'overlap' ? p.mb : undefined,
            // the part's own flag first: a list saved before sources were told apart by topology holds one flag per source, the last part's, and the part's own `tc` is the one it was added with
            template:
              src && typeof p.ts === 'number'
                ? { sequence: src.sequence, circular: typeof p.tc === 'boolean' ? p.tc : src.circular, start: p.ts, ...(typeof src.name === 'string' ? { name: src.name } : {}), ...(typeof src.genbank === 'string' ? { genbank: src.genbank } : {}) }
                : undefined,
          }
        })
    : []
}

/** The stored form of a list (the inverse of `partsOfStoredForm`): the parts, and every source construct once under its key. The one writing of it, for the same two users. */
export function storedFormOf(list: readonly AssemblyPart[]): { stored: StoredPart[]; sources: StoredSources } {
  const stored: StoredPart[] = []
  const used: StoredSources = {}
  for (const p of list) {
    const s: StoredPart = { id: p.id, name: p.name, sequence: p.sequence, source: p.source }
    if (p.reversed) s.rev = true
    if (p.annotations?.length) s.an = p.annotations
    if (p.unmarked) s.um = true
    if (p.madeBy) s.mb = p.madeBy
    if (p.template) {
      const key = sourceKey(p.template.sequence, p.template.circular)
      used[key] = { sequence: p.template.sequence, circular: p.template.circular, ...(p.template.name !== undefined ? { name: p.template.name } : {}), ...(p.template.genbank !== undefined ? { genbank: p.template.genbank } : {}) }
      s.tk = key
      s.ts = p.template.start
      s.tc = p.template.circular
    }
    stored.push(s)
  }
  return { stored, sources: used }
}

/** The largest number among the ids of a list ("p12" is 12): the next part made gets a number after it. */
function raiseCounterTo(list: readonly AssemblyPart[]) {
  for (const p of list) {
    const n = Number(String(p.id).replace(/\D/g, ''))
    if (Number.isFinite(n)) counter = Math.max(counter, n)
  }
}

function load(): AssemblyPart[] {
  if (cache) return cache
  const stored = readJSON<unknown>(KEY, [])
  const stash = readJSON<StoredSources>(SOURCES_KEY, {})
  sources = stash && typeof stash === 'object' ? stash : {}
  const list = partsOfStoredForm(stored, sources)
  raiseCounterTo(list)
  cache = list
  return list
}

function save(next: AssemblyPart[], name?: string, annotate?: boolean) {
  cache = next
  if (name !== undefined) {
    nameCache = name
    writeJSON(NAME_KEY, name)
  }
  if (annotate !== undefined) {
    annotateCache = annotate
    writeRememberedAnnotateSetting(ANNOTATE_KEY, annotate)
  }
  const { stored, sources: used } = storedFormOf(next)
  sources = used
  writeJSON(SOURCES_KEY, used)
  writeJSON(KEY, stored)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ASSEMBLY_PARTS_CHANGED_EVENT))
}

export const getAssemblyParts = (): AssemblyPart[] => load()

/**
 * The name the list carries: the design it was handed over from (`replaceAssemblyParts`), empty for a list made from the maps. Custom cloning names its product after it. It lives and goes with the list: replaced by
 * the next hand-over, cleared with the list (Clear, or the last part removed), kept while parts are added to or taken out of a list that stays.
 */
export function getAssemblyName(): string {
  if (nameCache === null) {
    const stored = readJSON<unknown>(NAME_KEY, '')
    nameCache = typeof stored === 'string' ? stored : ''
  }
  return nameCache
}

/**
 * The setting of the whole list: whether its parts are written into the finished construct as features named after them ("Annotate parts"; on where nothing was chosen). It applies to every part of the
 * list (`setAnnotateParts`) and is the default of a part added later (`partFrom`); the switch of a single part is the exception (`setAssemblyPartUnmarked`) and does not change it. It is a setting of the user and is
 * remembered like the others: set by the hand-over of a design, kept while parts are added or taken out, and left as it is by Clear (`clearAssemblyParts`). A page reads it with `useSyncExternalStore(subscribeAssemblyParts, getAnnotateParts)`.
 */
export function getAnnotateParts(): boolean {
  if (annotateCache === null) annotateCache = readRememberedAnnotateSetting(ANNOTATE_KEY)
  return annotateCache
}

/** "Annotate parts" for the whole list in ONE write: every part present is written as a feature named after it (`on`) or not, and so is every part added later. */
export function setAnnotateParts(on: boolean) {
  save(load().map((p) => ({ ...p, unmarked: on ? undefined : true })), undefined, on)
}

/**
 * Tell `onChange` whenever the list changes in this page (every write of it says so by ASSEMBLY_PARTS_CHANGED_EVENT); returns the way to stop. With `getAssemblyParts` this is the way for
 * a view to read the list as it is, without a copy of its own: `useSyncExternalStore(subscribeAssemblyParts, getAssemblyParts)`. Every write replaces the list, so the list read is a new
 * array exactly when something changed.
 */
export function subscribeAssemblyParts(onChange: () => void): () => void {
  window.addEventListener(ASSEMBLY_PARTS_CHANGED_EVENT, onChange)
  return () => window.removeEventListener(ASSEMBLY_PARTS_CHANGED_EVENT, onChange)
}

/** A name no other part of the list has: "Name", "Name (2)", ... */
export function uniqueName(name: string, taken: readonly string[]): string {
  const base = name.trim() || 'Part'
  if (!taken.includes(base)) return base
  for (let i = 2; ; i++) if (!taken.includes(`${base} (${i})`)) return `${base} (${i})`
}

/** What a part is made of when it is put in the list (the id is the list's). `reversed`: the bases are already the reverse strand of the source (see `reversedPart`). */
export interface AssemblyPartInput {
  name: string
  sequence: string
  source: string
  template?: PartTemplate
  annotations?: PartAnnotation[]
  reversed?: boolean
  unmarked?: boolean
}

/**
 * The part the list holds for `input`, named so that no part of `list` has its name. The one place that makes a part (adding one and replacing the list both go through it). A part whose input says
 * nothing about `unmarked` follows the setting of the list (`annotate`); one that says (a block of a design that was switched either way) keeps its own choice.
 */
function partFrom(input: AssemblyPartInput, list: readonly AssemblyPart[], annotate: boolean = getAnnotateParts()): AssemblyPart {
  return {
    id: `p${++counter}`,
    name: uniqueName(input.name, list.map((p) => p.name)),
    sequence: input.sequence.toUpperCase(),
    source: input.source,
    reversed: input.reversed ? true : undefined,
    unmarked: (input.unmarked ?? !annotate) ? true : undefined,
    template: input.template && input.template.sequence.length <= MAX_TEMPLATE_BASES ? { ...input.template, sequence: input.template.sequence.toUpperCase() } : undefined,
    annotations: input.annotations?.length ? input.annotations : undefined,
  }
}

export function addAssemblyPart(input: AssemblyPartInput): AssemblyPart {
  const list = load()
  const part = partFrom(input, list)
  save([...list, part])
  return part
}

/**
 * The whole list replaced by `inputs`, in their order, in ONE write (the list changes once, so a window that shows it draws once), and named `name` (the design it comes from; empty for none). `annotate`: the
 * setting of the list that goes with it (the design's "Annotate blocks"); left out, the setting stays as it is.
 */
export function replaceAssemblyParts(inputs: readonly AssemblyPartInput[], name = '', annotate?: boolean): AssemblyPart[] {
  const setting = annotate ?? getAnnotateParts()
  const list: AssemblyPart[] = []
  for (const input of inputs) list.push(partFrom(input, list, setting))
  save(list, list.length ? name.trim() : '', annotate)
  return list
}

/**
 * The list replaced by `parts` EXACTLY as they are, ids included: a saved Custom cloning window names its parts by these ids in the plan it holds (`cloningDocument.ts`), so a part may not
 * be given a new one (`replaceAssemblyParts` makes new parts and numbers them). The next part made gets an id after the highest of them. The list-level values of the file go with them: the name the
 * list carried and the setting "Annotate parts", which is the default of a part added later (the switch of each part came with the part).
 */
export function restoreAssemblyParts(parts: readonly AssemblyPart[], list: { name: string; annotateParts: boolean }): void {
  load()
  raiseCounterTo(parts)
  save([...parts], list.name, list.annotateParts)
}

export function removeAssemblyPart(id: string) {
  const left = load().filter((p) => p.id !== id)
  save(left, left.length ? undefined : '') // a list with no part left has no name either
}

/** Take every part out and the name of the list with them. The setting "Annotate parts" stays as it is: it is a setting of the user, independent of Clear (his decision of 29.11.2026). */
export function clearAssemblyParts() {
  save([], '')
}

/**
 * A part is written into the finished construct as a feature named after it (the default), or not (`unmarked`: the annotation of its source stands for it). The switch of the parts
 * list and the hand-over of a Designer block both set it here; nothing else about the part changes.
 */
export function setAssemblyPartUnmarked(id: string, unmarked: boolean) {
  save(load().map((p) => (p.id === id ? { ...p, unmarked: unmarked ? true : undefined } : p)))
}

/** How a part is made, where not by PCR on its template: annealed oligos or overlap extension (`undefined` takes it back to PCR). Nothing else about the part changes. */
export function setAssemblyPartMadeBy(id: string, madeBy: MadeBy | undefined) {
  save(load().map((p) => (p.id === id ? { ...p, madeBy } : p)))
}

export function renameAssemblyPart(id: string, name: string) {
  const list = load()
  const others = list.filter((p) => p.id !== id).map((p) => p.name)
  save(list.map((p) => (p.id === id ? { ...p, name: uniqueName(name, others) } : p)))
}

/**
 * The part turned round: its bases reverse complemented, and its template with it (the PCR then runs on the other strand of the source),
 * so that a plan reads the part in the new direction. A circular source keeps its length; the part's start moves to where its last base
 * stood on the reverse strand. Turning a part twice gives the part back.
 */
export function reversedPart(p: AssemblyPart): AssemblyPart {
  const len = p.sequence.length
  const t = p.template
  const template = t
    ? { ...t, sequence: revComp(t.sequence), start: t.circular ? mod(t.sequence.length - t.start - len, t.sequence.length) : t.sequence.length - t.start - len }
    : undefined
  return { ...p, sequence: revComp(p.sequence), template, reversed: p.reversed ? undefined : true, annotations: p.annotations ? reversedAnnotations(p.annotations, len) : undefined }
}

export function reverseAssemblyPart(id: string) {
  save(load().map((p) => (p.id === id ? reversedPart(p) : p)))
}

/** Move a part one place up (-1) or down (+1); the list stays a circle, so the first and the last are neighbours. */
export function moveAssemblyPart(id: string, delta: -1 | 1) {
  const list = [...load()]
  const i = list.findIndex((p) => p.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j], list[i]]
  save(list)
}

/** Move a part to a place in the list (the place it has once it is there: drag and drop on the ring); the list is a circle that begins at the top of the ring. */
export function moveAssemblyPartTo(id: string, to: number) {
  const list = load()
  const i = list.findIndex((p) => p.id === id)
  if (i < 0 || to < 0 || to >= list.length || to === i) return
  save(movedTo(list, i, to))
}

/** Test hook: forget the cached list so the next read goes to storage again. */
export function resetAssemblyPartsCache() {
  cache = null
  nameCache = null
  annotateCache = null
  counter = 0
  sources = {}
}
