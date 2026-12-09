// The parts the user collects for a custom assembly, as DATA: what a part is, how it is stored and read back, how it is named, turned round and made. No list, no storage, no window here: the list
// that holds parts is `assemblyList.ts` (one per Custom cloning window, plus the one that is remembered between sessions), and `assemblyParts.ts` is the door the rest of the app comes in by.
//
// A part taken from a map remembers the construct it was cut out of: that construct is the molecule the PCR runs on, so the primers are checked against ALL of it (a primer unique inside a
// 300 bp part may bind three times in the 9 kb plasmid). The source sequences are stored once each, in a key of their own, so a quota failure on them cannot cost the list itself.
import { revComp } from '../../util/dna'
import type { MadeBy, PartTemplate } from './cloningTypes'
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

/** The longest source construct that is kept as a PCR template (a genome of a few hundred kb is a normal source; beyond a megabase the list would not fit the browser's storage). */
export const MAX_TEMPLATE_BASES = 1_000_000
/** The longest source whose whole record (GenBank text with its annotations) is kept with its parts: a plasmid or a few hundred kb; a larger genome keeps its bases only, and its source window shows the bases. */
export const MAX_STORED_RECORD_BASES = 300_000

let counter = 0

/** The largest number among the ids of a list ("p12" is 12): the next part made gets a number after it. One counter for every list, so that no two parts of the app share an id. */
export function raiseCounterTo(list: readonly AssemblyPart[]) {
  for (const p of list) {
    const n = Number(String(p.id).replace(/\D/g, ''))
    if (Number.isFinite(n)) counter = Math.max(counter, n)
  }
}

/** Test hook: the next part made gets the number 1 again. */
export function resetPartCounter() {
  counter = 0
}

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
export function partFrom(input: AssemblyPartInput, list: readonly AssemblyPart[], annotate: boolean): AssemblyPart {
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
