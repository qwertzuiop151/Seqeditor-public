// The folder, as fragments: every plasmid of the library index cut with the enzyme, each fragment
// with its overhang pair, length and the annotations lying inside it. This is what the window
// searches ("GFP" finds the modules that carry one) and what it offers when a link is missing.
// Positions only, no bases: the index of a large folder must stay small.
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { featureHaystack, featureTerms, idOfFile, type SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { hash53 } from '../../util/hash53'
import { isPrimerAnnotation } from '../../map/annotations'
import { clipToExtent, cutLayout, featureTouchesExtent, type FragmentSpan, type SourceFeature, type SourcePart } from './assemble'
import { COUNTER_SELECTION_MARKERS, counterSelectionIn, type CounterSelectionMarker } from './counterSelection'
import type { OverhangSystem } from './overhangSystems'
import { circSlice } from '../../util/circular'

/**
 * The overhangs of a system as the set the ends of a fragment are tested against, or null where the system names none (a new system that is still empty restricts nothing: there is nothing to test against).
 */
export const systemOverhangSet = (system: OverhangSystem | undefined): ReadonlySet<string> | null => (system && system.overhangs.length ? new Set(system.overhangs.map((o) => o.seq)) : null)

/**
 * Can a fragment with these two ends take part in an assembly of the system? Only if BOTH ends are overhangs of the system, read in the same direction (as the fragment is stored, or both reverse complemented for a
 * part stored the other way round). A fragment with one end that is no overhang of the system ("A to some other four bases", as every BsaI cut of a genome gives) can neither follow nor precede a part of the system, and
 * is no part of it. `known` null (the system names no overhang) lets everything through.
 */
export const endsBelongToSystem = (left: string, right: string, known: ReadonlySet<string> | null): boolean =>
  !known || (known.has(left) && known.has(right)) || (known.has(revComp(right)) && known.has(revComp(left)))

export interface IndexedFragment {
  partId: string
  partName: string
  left: string
  right: string
  length: number
  siteCount: number
  /** Annotation names lying (partly) inside the fragment, first occurrence order. */
  contains: string[]
  /** Lower case: plasmid name, annotation names, types and qualifier values. */
  haystack: string
  /** Lower case, one entry per annotation inside the fragment: its name, type and qualifier values (what each term of "GFP + NOS terminator" is matched against). */
  annotations: string[]
  /** Placeholder gene this slot carries (ccdB, sacB ...): an empty vector, a placeholder, not a part. */
  marker?: string
  /**
   * What makes two listed fragments the SAME part: the overhangs, the bases and the annotations a product would carry from
   * them (see `fragmentIdentity`). Fragments with equal identities are interchangeable in an assembly, and `groupIdentical`
   * lists them once. Absent on a fragment that is not offered (it carries recognition sites), which is never grouped.
   */
  identity?: string
}

const featureLength = (f: SourceFeature, n: number) => (f.end >= f.start ? f.end - f.start + 1 : n - f.start + f.end + 1)

/**
 * The mark of an overhang ("A", "B", "gb"): no longer than the overhang itself and named by at most two
 * characters. It labels a seam, not a module, so it is no content, wherever it sits in the fragment.
 */
const isOverhangMark = (f: SourceFeature, overhangLen: number, n: number) => featureLength(f, n) <= overhangLen && f.name.trim().length <= 2

/** The id of the plasmid a record was read from (the key of its file, `idOfFile`). */
export function recordId(rec: SearchRecord): string {
  return idOfFile(rec.folderIdx, rec.rel)
}

export function recordName(rec: SearchRecord): string {
  return rec.displayName.replace(/\.[A-Za-z0-9]{1,5}$/, '')
}

export function partOf(rec: SearchRecord): SourcePart {
  return {
    id: recordId(rec),
    name: recordName(rec),
    sequence: rec.sequence,
    circular: rec.circular,
    features: rec.features as SourceFeature[],
  }
}

/**
 * The identity of a fragment: its overhangs, its length, a hash of its bases (case does not matter) and a hash of the
 * annotations a product would carry from it, each as `clipToExtent` gives it (name, type, strand, the stretch inside the
 * fragment, the exons of a joined feature that lie inside it, whether the cut took a piece, the length of the whole feature), in an order that does not depend on the file.
 * A PART BRINGS THE STRAND IT IS PLACED ON (whole-app review stage 2, ggB-06): the top strand when it lies the right way round,
 * the bottom strand when it is reversed (`productOf`). The two strands cover different bases at the ends (each reaches over the
 * overhang of one end), so the annotations are taken from BOTH extents; two plasmids that differ only by an annotation on the
 * right overhang look alike on the top strand and give different products when reversed.
 * Primers are left out, as they are from "Contains": they say how a plasmid was made, not what the part is. Measured on the
 * 347 site-free fragments of a real folder (2026-11-12): 166 distinct by overhangs and bases, 174 with the annotations, 178
 * with the primers as well, and the one plasmid that the primers set apart looked exactly like the other 145 in the list.
 * Positions and hashes only: the index of a large folder must stay small.
 */
export function fragmentIdentity(span: FragmentSpan, bases: string, features: readonly SourceFeature[], n: number): string {
  const carried: string[] = []
  for (const f of features) {
    if (isPrimerAnnotation(f)) continue
    for (const [strand, start, len] of [['top', span.topStart, span.topLen], ['bottom', span.botStart, span.botLen]] as const)
      for (const p of clipToExtent(f, start, len, n)) carried.push([strand, f.name, f.type, f.strand, p.lo, p.hi, p.cutStart ? 1 : 0, p.cutEnd ? 1 : 0, p.flen, ...(p.exons ? [p.exons.map((e) => `${e.lo}-${e.hi}`).join(',')] : [])].join('\u0001'))
  }
  carried.sort()
  return `${span.left}|${span.right}|${span.topLen}|${hash53(bases.toUpperCase())}|${hash53(carried.join('\u0002'))}`
}

export interface FragmentGroup {
  /** The entry that stands for the group: its first fragment, in the order of the list that was given. */
  first: IndexedFragment
  /** Every fragment of the group in that order; the first of them is `first`. */
  members: IndexedFragment[]
}

/**
 * Fragments that are the same part (equal `identity`) as ONE entry each, in the order of their first member. A fragment with
 * no identity stands alone. Nothing is left out: all members are in the group, and the window states how many there are.
 * The window groups AFTER it has filtered (search, what still fits beside the chosen parts), so a group holds only what the
 * list would show anyway, and a search for one plasmid's name gives that plasmid.
 */
export function groupIdentical(list: readonly IndexedFragment[]): FragmentGroup[] {
  const byIdentity = new Map<string, FragmentGroup>()
  const out: FragmentGroup[] = []
  for (const f of list) {
    const known = f.identity ? byIdentity.get(f.identity) : undefined
    if (known) {
      known.members.push(f)
      continue
    }
    const group: FragmentGroup = { first: f, members: [f] }
    out.push(group)
    if (f.identity) byIdentity.set(f.identity, group)
  }
  return out
}

/**
 * The plasmids of a group, by name, for the tooltip of its row: the commonest case is a folder of vectors built on one backbone,
 * and the names are what tells them apart. A name that stands for two files (a copy in another folder) says so.
 */
export function groupMemberNames(group: FragmentGroup, limit = 40): string {
  const files = new Map<string, number>()
  for (const m of group.members) files.set(m.partName, (files.get(m.partName) ?? 0) + 1)
  const names = [...files.entries()].map(([name, n]) => (n > 1 ? `${name} (${n} files)` : name))
  return names.length > limit ? `${names.slice(0, limit).join(', ')}, and ${names.length - limit} more` : names.join(', ')
}

/** The member of a group that is chosen, if one is: it stands for its group in the list (the other members no longer fit beside it, so the row is alone then). */
export function chosenMemberOf(group: FragmentGroup, chosenIds: readonly string[]): IndexedFragment | undefined {
  return group.members.find((m) => chosenIds.includes(m.partId))
}

/**
 * The fragment that Enter in the search field adds: the first row of the list whose group has no chosen member yet, as a click on that row adds it. Null where the list is empty or every row is
 * chosen already (nothing is added then, and the text stays). `groups` is the list in the order it is shown.
 */
export function firstFragmentToAdd(groups: readonly FragmentGroup[], chosenIds: readonly string[]): IndexedFragment | null {
  const group = groups.find((g) => !chosenMemberOf(g, chosenIds))
  return group ? group.first : null
}

/**
 * What makes two enzymes cut a plasmid alike: the whole definition, never the name alone. A custom enzyme can be made under the name of a shipped one (the dialog does not
 * check the name and the store replaces by name), with other cut offsets, and a cache keyed by the name then keeps serving the cuts of the old definition (whole-app review
 * stage 2, gg-02). Every field the cut positions are read from is in it.
 */
const enzymeKey = (e: Enzyme): string => [e.name, e.site, e.forwardRegex, e.reverseRegex, e.topSnipOffset, e.bottomSnipOffset, e.usForward, e.usReverse, e.cutType].join('|')

// One entry per record and enzyme: the index grows while a folder is still being read, and the
// records already cut must not be cut again on every batch.
const cache = new WeakMap<SearchRecord, { key: string; list: IndexedFragment[] }>()
// The cut itself depends on the enzyme only, so a change of placeholder genes re-translates the slots
// without cutting the plasmid again.
// One layout per record AND enzyme: the settings dialog looks at a folder under the enzyme being typed while the window
// keeps listing it under the system's own.
const layoutCache = new WeakMap<SearchRecord, Map<string, ReturnType<typeof cutLayout>>>()
function layoutOf(rec: SearchRecord, enzyme: Enzyme, key: string = enzymeKey(enzyme)) {
  let byEnzyme = layoutCache.get(rec)
  if (!byEnzyme) layoutCache.set(rec, (byEnzyme = new Map()))
  let layout = byEnzyme.get(key)
  if (!layout) byEnzyme.set(key, (layout = cutLayout(rec.sequence, rec.circular, enzyme)))
  return layout
}

/**
 * The overhangs the folders carry under `enzyme`, commonest first: the ends of the site-free fragments, which are the
 * ones a reaction joins. What a new system is started from ("Add overhangs found in the folders"), so it is read under
 * the enzyme the system is being given, not under the one of the system on screen.
 */
export function overhangsInFolder(records: readonly SearchRecord[], enzyme: Enzyme): string[] {
  const count = new Map<string, number>()
  const key = enzymeKey(enzyme)
  for (const rec of records) {
    if (!rec.sequence) continue
    for (const s of layoutOf(rec, enzyme, key).spans) {
      if (s.siteCount !== 0) continue
      for (const o of [s.left, s.right]) count.set(o, (count.get(o) ?? 0) + 1)
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([o]) => o)
}

function fragmentsOfRecord(rec: SearchRecord, enzyme: Enzyme, enzymeId: string, markers: readonly CounterSelectionMarker[], key: string, known: ReadonlySet<string> | null): IndexedFragment[] {
  const hit = cache.get(rec)
  if (hit && hit.key === key) return hit.list
  const layout = layoutOf(rec, enzyme, enzymeId)
  // The index separates what is SHOWN from what is SEARCHED. Shown ("Contains", the tooltip): the fragment's
  // own annotations, without primers or oligos (they say how the plasmid was made, not what the module is).
  // Searched: the same plus the primers, so "mCherry" still finds the mCherry-linker module whose file only
  // names it in a primer. Neither list has the whole-sequence source or the marks of overhangs.
  const features = rec.features.filter((f) => f.type.toLowerCase() !== 'source')
  const name = recordName(rec)
  // Only the pieces between two overhangs of the system are indexed at all: a genome cut with the enzyme gives thousands of pieces whose ends are any four bases, and none of them can be a part of the system; they are
  // not given a haystack, an identity or a place in the list (an index of a large folder must stay small).
  const list: IndexedFragment[] = layout.spans.filter((s) => endsBelongToSystem(s.left, s.right, known)).map((s) => {
    const innerStart = s.topStart + s.left.length
    const innerLen = s.topLen - s.left.length
    const inside = innerLen > 0
      ? features.filter((f) => featureTouchesExtent(f as SourceFeature, innerStart, innerLen, layout.n) && !isOverhangMark(f as SourceFeature, s.left.length, layout.n))
      : []
    const contains: string[] = []
    for (const f of inside) if (f.name && !isPrimerAnnotation(f) && !contains.includes(f.name)) contains.push(f.name)
    const haystack = [name, ...inside.flatMap((f) => [...featureHaystack(f), f.type])].join('\n').toLowerCase()
    const annotations = inside.map((f) => [...featureHaystack(f), f.type].join('\n').toLowerCase())
    // Only a site-free fragment can be listed at all, so only those are translated and given an identity.
    const bases = s.siteCount === 0 ? circSlice(rec.sequence, s.topStart, s.topLen) : ''
    const found = s.siteCount === 0 ? counterSelectionIn(bases, markers) : []
    const identity = s.siteCount === 0 ? fragmentIdentity(s, bases, features as SourceFeature[], layout.n) : undefined
    return { partId: recordId(rec), partName: name, left: s.left, right: s.right, length: s.topLen, siteCount: s.siteCount, contains, haystack, annotations, ...(identity ? { identity } : {}), ...(found.length ? { marker: found.join(', ') } : {}) }
  })
  cache.set(rec, { key, list })
  return list
}

/**
 * What the window lists: fragments WITHOUT a recognition site. A fragment that still carries the
 * enzyme's sites (the backbone of an entry plasmid, the cassette of a destination vector) is what the
 * reaction discards, so it is no part of any assembly and never appears in a list (decided 2026-10-22).
 */
export const siteFree = (list: readonly IndexedFragment[]): IndexedFragment[] => list.filter((f) => f.siteCount === 0)

/** Without the placeholder slots of empty vectors (counter-selection marker in the slot). */
export const withoutEmptyVectors = (list: readonly IndexedFragment[]): IndexedFragment[] => list.filter((f) => !f.marker)

/**
 * `markers` are the placeholder genes of the system in use (what marks a slot as an empty vector); a change
 * of enzyme or of markers re-cuts a record, nothing else does.
 *
 * `system`: the fragments of the index are the ones between two overhangs of that system (`endsBelongToSystem`); where it is left out, or names no overhang, every piece the enzyme cuts is indexed.
 */
/** How many site-free slots of the folders carry `marker`: what listing it as a placeholder gene would take out of the list. */
export function slotsCarrying(records: readonly SearchRecord[], enzyme: Enzyme, marker: CounterSelectionMarker): number {
  let n = 0
  const key = enzymeKey(enzyme)
  for (const rec of records) {
    if (!rec.sequence) continue
    for (const s of layoutOf(rec, enzyme, key).spans) if (s.siteCount === 0 && counterSelectionIn(circSlice(rec.sequence, s.topStart, s.topLen), [marker]).length) n++
  }
  return n
}

export function indexFragments(records: readonly SearchRecord[], enzyme: Enzyme, markers: readonly CounterSelectionMarker[] = COUNTER_SELECTION_MARKERS, system?: OverhangSystem): IndexedFragment[] {
  const enzymeId = enzymeKey(enzyme)
  const known = systemOverhangSet(system)
  // the overhangs of the system are part of the key: another system re-translates the pieces of a record (the cut itself is cached by the enzyme alone)
  const key = `${enzymeId}|${markers.map((m) => `${m.name}=${m.protein}`).join(';')}|${known ? [...known].sort().join(',') : ''}`
  const out: IndexedFragment[] = []
  for (const rec of records) if (rec.sequence) out.push(...fragmentsOfRecord(rec, enzyme, enzymeId, markers, key, known))
  return out
}

/**
 * The search field. Words are ANDed. A word matches the plasmid name or anything an annotation
 * inside the fragment says; a word of 3-8 bases also matches an overhang (either end, either
 * orientation); "A-B" or "A>B" with two names of the system matches that overhang pair; "A>" matches the fragments that START at the overhang A (a name of the system, or its bases) and ">A" those that END at it,
 * either orientation, and nothing else: a word that names an overhang this way is no search of the text ("G>A" in a note on a point mutation is not found by "G>").
 *
 * A "+" separates features that must all be present: "GFP + NOS terminator" is a fragment with an
 * annotation that says GFP and an annotation that says both NOS and terminator (the words of one term
 * belong to one annotation, or to the plasmid name). Without a "+" the words may be spread over the
 * whole fragment, as before.
 */
export function fragmentMatcher(query: string, system?: OverhangSystem): (f: IndexedFragment) => boolean {
  const seqOf = (name: string) => system?.overhangs.find((o) => o.name.toLowerCase() === name.toLowerCase())?.seq
  const wordTest = (w: string): ((f: IndexedFragment, text: string) => boolean) => {
    const lower = w.toLowerCase()
    const pair = /^([^>\-→\s]+)[>\-→]([^>\-→\s]+)$/.exec(w)
    const a = pair ? seqOf(pair[1]) : undefined
    const b = pair ? seqOf(pair[2]) : undefined
    const bases = /^[ACGT]{3,8}$/i.test(w) ? w.toUpperCase() : ''
    // "G>" (also "G→") and ">G": the overhang is a name of the system, else bases
    const overhangOf = (name: string) => seqOf(name) ?? (/^[ACGT]{3,8}$/i.test(name) ? name.toUpperCase() : undefined)
    const startName = /^([^>\-→\s]+)[>→]$/.exec(w)?.[1]
    const endName = /^[>→]([^>\-→\s]+)$/.exec(w)?.[1]
    const startsAt = startName ? overhangOf(startName) : undefined
    const endsAt = endName ? overhangOf(endName) : undefined
    if (startsAt) return (f) => f.left === startsAt || revComp(f.right) === startsAt
    if (endsAt) return (f) => f.right === endsAt || revComp(f.left) === endsAt
    return (f, text) => {
      if (text.includes(lower)) return true
      if (bases && [f.left, f.right, revComp(f.left), revComp(f.right)].some((o) => o === bases)) return true
      if (a && b && ((f.left === a && f.right === b) || (revComp(f.right) === a && revComp(f.left) === b))) return true
      return false
    }
  }
  const terms = featureTerms(query).map((term) => term.split(/\s+/))
  if (terms.length > 1) {
    const termTests = terms.map((words) => words.map(wordTest))
    return (f) => termTests.every((tests) => [f.partName.toLowerCase(), ...f.annotations].some((text) => tests.every((t) => t(f, text))))
  }
  const tests = (terms[0] ?? []).map(wordTest)
  return (f) => tests.every((t) => t(f, f.haystack))
}

const byName = (x: IndexedFragment, y: IndexedFragment) => x.partName.localeCompare(y.partName, undefined, { numeric: true, sensitivity: 'base' })

/**
 * Fragments that can fill a gap from `from` to `to`, in either orientation.
 *
 * Only fragments WITHOUT a recognition site are offered. A fragment that still carries its sites is a
 * vector backbone: joined to a chain it closes a ring that the enzyme cuts again, so it is never what
 * a gap asks for (offering one was the first version's mistake: a lone promoter entry vector was told
 * to close "B to A" with another entry vector's backbone). Anything can still be added by searching.
 */
export function fragmentsBetween(list: readonly IndexedFragment[], from: string, to: string, exclude: ReadonlySet<string>): IndexedFragment[] {
  return list
    .filter((f) => f.siteCount === 0 && !exclude.has(f.partId) && ((f.left === from && f.right === to) || (revComp(f.right) === from && revComp(f.left) === to)))
    .sort(byName)
}

/** Site-free fragments that begin with `overhang`, in either orientation: what can follow a chain's right end. */
export function fragmentsFrom(list: readonly IndexedFragment[], overhang: string, exclude: ReadonlySet<string>): IndexedFragment[] {
  return list.filter((f) => f.siteCount === 0 && !exclude.has(f.partId) && (f.left === overhang || revComp(f.right) === overhang)).sort(byName)
}

/** Site-free fragments that end with `overhang`, in either orientation: what can precede a chain's left end. */
export function fragmentsInto(list: readonly IndexedFragment[], overhang: string, exclude: ReadonlySet<string>): IndexedFragment[] {
  return list.filter((f) => f.siteCount === 0 && !exclude.has(f.partId) && (f.right === overhang || revComp(f.left) === overhang)).sort(byName)
}

/**
 * One entry per plasmid (the first fragment of it). The offered parts are added by plasmid: two fragments of one plasmid that
 * fill the same gap are one action, so they are one chip.
 */
export function onePerPlasmid(list: readonly IndexedFragment[]): IndexedFragment[] {
  const seen = new Set<string>()
  return list.filter((f) => (seen.has(f.partId) ? false : (seen.add(f.partId), true)))
}

/**
 * A key for each row of a list of fragments: the plasmid and its overhang pair, and a running number only where that is not
 * enough (a plasmid with two fragments of one pair). It does not depend on the row's place in the list, so a row keeps its key
 * (and its DOM node) while the list is filtered or sorted.
 */
export function fragmentKeys(list: readonly IndexedFragment[]): string[] {
  const count = new Map<string, number>()
  return list.map((f) => {
    const base = `${f.partId}|${f.left}|${f.right}`
    const n = count.get(base) ?? 0
    count.set(base, n + 1)
    return n === 0 ? base : `${base}#${n}`
  })
}

export interface UsedLink {
  partId: string
  left: string
  right: string
}

/**
 * Does a fragment still fit beside what is already chosen? A slot takes one part: a fragment that starts where a
 * chosen part starts (the same slot, or a longer module from the same overhang), ends where one ends, or is the
 * same slot read the other way round, cannot join the same ring. A chosen part itself always stays listed.
 * Deliberately NOT compared by reverse complement beyond the same slot: in a grammar whose overhangs are reverse
 * complements of each other (GreenGate 2.0: GCAG and CTGC) a part that starts at one is a legitimate neighbour
 * of a part that ends at the other.
 */
export function fitsBeside(f: IndexedFragment, used: readonly UsedLink[]): boolean {
  return used.every(
    (u) => u.partId === f.partId || !(f.left === u.left || f.right === u.right || (revComp(f.right) === u.left && revComp(f.left) === u.right)),
  )
}

/**
 * The fragments to list beside what is already chosen. The slot of an EMPTY VECTOR (a counter-selection gene
 * in it) is a container, not a competing part: it is where the modules go, the vector's backbone is what the
 * ring uses. So such a part's slot occupies nothing, and its slot row is always listed (when empty vectors are
 * shown at all). `containerIds` are the plasmids that carry such a slot, taken from the UNFILTERED index.
 */
export function fragmentsThatFit(
  list: readonly IndexedFragment[],
  used: readonly UsedLink[],
  containerIds: ReadonlySet<string>,
): IndexedFragment[] {
  const occupied = used.filter((u) => !containerIds.has(u.partId))
  return list.filter((f) => f.marker || fitsBeside(f, occupied))
}
