// The parts the user has collected for a custom assembly: stretches taken from maps (a selection, a feature), each with the annotations of its source.
// One shared list for the whole session (the "Custom cloning" window shows it, every map adds to it) kept in localStorage
// so a restart does not lose it. The ORDER is the order of the parts in the finished circle.
//
// A part taken from a map remembers the construct it was cut out of: that construct is the molecule the PCR runs on, so the primers
// are checked against ALL of it (a primer unique inside a 300 bp part may bind three times in the 9 kb plasmid). The source
// sequences are stored once each, in a key of their own, so a quota failure on them cannot cost the list itself.
import { readJSON, writeJSON } from '../../util/localStore'
import { revComp } from '../../util/dna'
import type { PartTemplate } from './cloningTypes'
import { reversedAnnotations, type PartAnnotation } from './partAnnotations'
import { mod } from '../../util/circular'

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
}

interface StoredPart {
  id: string
  name: string
  sequence: string
  source: string
  rev?: boolean
  an?: PartAnnotation[]
  /** Key into the stored sources, the part's start in that source, and whether the source is circular. */
  tk?: string
  ts?: number
  tc?: boolean
}

const KEY = 'seqeditor.assembly.parts.v1'
const SOURCES_KEY = 'seqeditor.assembly.sources.v1'
export const ASSEMBLY_PARTS_CHANGED_EVENT = 'seqeditor:assembly-parts-changed'
/** Asks the Workspace to open the Custom cloning window if it is not open (sent by every "Add to assembly"; an open window is left where it is). */
export const OPEN_CUSTOM_CLONING_EVENT = 'seqeditor:open-custom-cloning'
/** The longest source construct that is kept as a PCR template (a genome of a few hundred kb is a normal source; beyond a megabase the list would not fit the browser's storage). */
export const MAX_TEMPLATE_BASES = 1_000_000

let cache: AssemblyPart[] | null = null
let sources: Record<string, { sequence: string; circular: boolean }> = {}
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

function load(): AssemblyPart[] {
  if (cache) return cache
  const stored = readJSON<unknown>(KEY, [])
  const stash = readJSON<Record<string, { sequence: string; circular: boolean }>>(SOURCES_KEY, {})
  sources = stash && typeof stash === 'object' ? stash : {}
  const list = Array.isArray(stored)
    ? stored
        .filter((p): p is StoredPart => !!p && typeof p === 'object' && typeof (p as StoredPart).sequence === 'string' && typeof (p as StoredPart).name === 'string')
        .map((p): AssemblyPart => {
          const src = p.tk ? sources[p.tk] : undefined
          return {
            id: String(p.id),
            name: p.name,
            sequence: p.sequence.toUpperCase(),
            source: String(p.source ?? ''),
            reversed: p.rev ? true : undefined,
            annotations: Array.isArray(p.an) ? p.an : undefined,
            // the part's own flag first: a list saved before sources were told apart by topology holds one flag per source, the last part's, and the part's own `tc` is the one it was added with
            template: src && typeof p.ts === 'number' ? { sequence: src.sequence, circular: typeof p.tc === 'boolean' ? p.tc : src.circular, start: p.ts } : undefined,
          }
        })
    : []
  for (const p of list) {
    const n = Number(String(p.id).replace(/\D/g, ''))
    if (Number.isFinite(n)) counter = Math.max(counter, n)
  }
  cache = list
  return list
}

function save(next: AssemblyPart[]) {
  cache = next
  const stored: StoredPart[] = []
  const used: Record<string, { sequence: string; circular: boolean }> = {}
  for (const p of next) {
    const s: StoredPart = { id: p.id, name: p.name, sequence: p.sequence, source: p.source }
    if (p.reversed) s.rev = true
    if (p.annotations?.length) s.an = p.annotations
    if (p.template) {
      const key = sourceKey(p.template.sequence, p.template.circular)
      used[key] = { sequence: p.template.sequence, circular: p.template.circular }
      s.tk = key
      s.ts = p.template.start
      s.tc = p.template.circular
    }
    stored.push(s)
  }
  sources = used
  writeJSON(SOURCES_KEY, used)
  writeJSON(KEY, stored)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ASSEMBLY_PARTS_CHANGED_EVENT))
}

export const getAssemblyParts = (): AssemblyPart[] => load()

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

export function addAssemblyPart(input: { name: string; sequence: string; source: string; template?: PartTemplate; annotations?: PartAnnotation[] }): AssemblyPart {
  const list = load()
  const part: AssemblyPart = {
    id: `p${++counter}`,
    name: uniqueName(input.name, list.map((p) => p.name)),
    sequence: input.sequence.toUpperCase(),
    source: input.source,
    template: input.template && input.template.sequence.length <= MAX_TEMPLATE_BASES ? { ...input.template, sequence: input.template.sequence.toUpperCase() } : undefined,
    annotations: input.annotations?.length ? input.annotations : undefined,
  }
  save([...list, part])
  return part
}

export function removeAssemblyPart(id: string) {
  save(load().filter((p) => p.id !== id))
}

export function clearAssemblyParts() {
  save([])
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

/** Test hook: forget the cached list so the next read goes to storage again. */
export function resetAssemblyPartsCache() {
  cache = null
  counter = 0
  sources = {}
}
