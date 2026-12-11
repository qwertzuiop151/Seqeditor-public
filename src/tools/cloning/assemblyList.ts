// The LIST of parts a Custom cloning window works on, one per window (issue #242, a project rule: what can be saved can be open several times at once; the state of such a window belongs to the window).
//
// An `AssemblyList` is the parts in the order they sit in the finished circle, the name the list carries (the design it came from) and the setting "Annotate parts", with every operation on them and a
// subscription for a view (`useSyncExternalStore(list.subscribe, list.getParts)`). Three kinds of list meet here:
//   - the list of a WINDOW (`assemblyListOfWindow`, kept under the window's payload): what a map's "Add to Custom cloning", the window's own controls and a saved file change;
//   - the REMEMBERED list (`loadDefault`, kept in the browser's storage): what a restart does not lose. Every list of a window writes its state through to it as it changes, so the list that was changed last is the
//     one that comes back; the FIRST window opened with no file takes it (the list outlives the window and the session), a window opened beside another starts empty;
//   - the TARGET (`targetAssemblyList`): the list of the window the user used last, else the remembered one. The functions of the old door (`addAssemblyPart`, `getAssemblyParts` ...) act on it, so that a caller outside any
//     window (a map's right-click menu, the hand-over of a design, a test) needs no window of its own.
import { readJSON, writeJSON } from '../../util/localStore'
import { readRememberedAnnotateSetting, writeRememberedAnnotateSetting } from '../../ui/rememberedAnnotateSetting'
import type { MadeBy } from './cloningTypes'
import { movedTo } from './partsRingModel'
import { partFrom, partsOfStoredForm, raiseCounterTo, resetPartCounter, reversedPart, storedFormOf, uniqueName, type AssemblyPart, type AssemblyPartInput, type StoredSources } from './assemblyPartModel'

const KEY = 'seqeditor.assembly.parts.v1'
const SOURCES_KEY = 'seqeditor.assembly.sources.v1'
/** The name of the list (the design it came from), kept beside it; empty where the list has none. */
const NAME_KEY = 'seqeditor.assembly.name.v1'
/** Whether the list writes its parts as features named after them (the setting of the whole list, "Annotate parts"), kept beside it; absent = on. */
const ANNOTATE_KEY = 'seqeditor.assembly.annotate.v1'
/** Said on `window` whenever the remembered list is written (whichever list of a window changed): the old door's `subscribeAssemblyParts` listens to it. */
export const ASSEMBLY_PARTS_CHANGED_EVENT = 'seqeditor:assembly-parts-changed'
/**
 * Asks the Workspace to show a Custom cloning window (sent by every "Add to Custom cloning" and by the hand-over of a design). The detail says which: `{ list }` the window that holds that list (raised, or
 * opened where none holds it), `{ seed }` a NEW window that starts with that content. Without a detail the window of the list that was used last.
 */
export const OPEN_CUSTOM_CLONING_EVENT = 'seqeditor:open-custom-cloning'

/** What a list holds: the parts, the name the list carries and the setting "Annotate parts". */
export interface AssemblyListState {
  parts: AssemblyPart[]
  name: string
  annotate: boolean
}

/** What an operation wrote besides the parts (the remembered list writes the name and the setting only where they were set, as it always did). */
interface Written {
  name: boolean
  annotate: boolean
}

let clock = 0

export class AssemblyList {
  private partsNow: AssemblyPart[]
  private nameNow: string
  private annotateNow: boolean
  private readonly listeners = new Set<() => void>()
  /** When the user last used the list (a change, a click in its window): the list `targetAssemblyList` picks is the one with the highest number. */
  touchedAt = 0

  private readonly written: (list: AssemblyList, what: Written) => void

  constructor(state: AssemblyListState, written: (list: AssemblyList, what: Written) => void) {
    this.partsNow = state.parts
    this.nameNow = state.name
    this.annotateNow = state.annotate
    this.written = written
  }

  /** The three, for a view to subscribe to: each answers the same value until something changes (a list is replaced by every write, so the parts read are a new array exactly when they changed). */
  readonly subscribe = (onChange: () => void): (() => void) => {
    this.listeners.add(onChange)
    return () => {
      this.listeners.delete(onChange)
    }
  }
  readonly getParts = (): AssemblyPart[] => this.partsNow
  /**
   * The name the list carries: the design it was handed over from (`replace`), empty for a list made from the maps. Custom cloning names its product after it. It lives and goes with the list: replaced by
   * the next hand-over, cleared with the list (Clear, or the last part removed), kept while parts are added to or taken out of a list that stays.
   */
  readonly getName = (): string => this.nameNow
  /**
   * The setting of the whole list: whether its parts are written into the finished construct as features named after them ("Annotate parts"; on where nothing was chosen). It applies to every part of the
   * list (`setAnnotateAll`) and is the default of a part added later; the switch of a single part is the exception (`setUnmarked`) and does not change it. It is remembered like the other settings of the user:
   * set by the hand-over of a design, kept while parts are added or taken out, and left as it is by Clear.
   */
  readonly getAnnotate = (): boolean => this.annotateNow

  state(): AssemblyListState {
    return { parts: this.partsNow, name: this.nameNow, annotate: this.annotateNow }
  }

  touch(): void {
    this.touchedAt = ++clock
  }

  /** Every write goes through here: the new parts (and name and setting where the operation gives them), the clock, the way the list is remembered, then the views. */
  private write(next: AssemblyPart[], name?: string, annotate?: boolean): void {
    this.partsNow = next
    if (name !== undefined) this.nameNow = name
    if (annotate !== undefined) this.annotateNow = annotate
    this.touch()
    this.written(this, { name: name !== undefined, annotate: annotate !== undefined })
    for (const fn of [...this.listeners]) fn()
  }

  /** This list takes the state of another (a window's list writes through to the remembered one), whole: parts, name and setting. */
  adopt(state: AssemblyListState): void {
    this.partsNow = state.parts
    this.nameNow = state.name
    this.annotateNow = state.annotate
    this.written(this, { name: true, annotate: true })
    for (const fn of [...this.listeners]) fn()
  }

  add(input: AssemblyPartInput): AssemblyPart {
    const part = partFrom(input, this.partsNow, this.annotateNow)
    this.write([...this.partsNow, part])
    return part
  }

  /**
   * Replaces the part with `id` in place (same position in the circle, issue #256). A fresh id is issued so stale junction pins of the old part's ends do not carry over;
   * returns the new part, or null when `id` is no longer in the list.
   */
  replacePart(id: string, input: AssemblyPartInput): AssemblyPart | null {
    const at = this.partsNow.findIndex((p) => p.id === id)
    if (at < 0) return null
    const others = this.partsNow.filter((p) => p.id !== id)
    const fresh = partFrom(input, others, this.annotateNow)
    const next = [...this.partsNow]
    next[at] = fresh
    this.write(next)
    return fresh
  }

  /**
   * The whole list replaced by `inputs`, in their order, in ONE write (the list changes once, so a window that shows it draws once), and named `name` (the design it comes from; empty for none). `annotate`: the
   * setting of the list that goes with it (the design's "Annotate blocks"); left out, the setting stays as it is.
   */
  replace(inputs: readonly AssemblyPartInput[], name = '', annotate?: boolean): AssemblyPart[] {
    const setting = annotate ?? this.annotateNow
    const list: AssemblyPart[] = []
    for (const input of inputs) list.push(partFrom(input, list, setting))
    this.write(list, list.length ? name.trim() : '', annotate)
    return list
  }

  /**
   * The list replaced by `parts` EXACTLY as they are, ids included: a saved Custom cloning window names its parts by these ids in the plan it holds (`cloningDocument.ts`), so a part may not
   * be given a new one (`replace` makes new parts and numbers them). The next part made gets an id after the highest of them. The list-level values of the file go with them: the name the
   * list carried and the setting "Annotate parts", which is the default of a part added later (the switch of each part came with the part).
   */
  restore(parts: readonly AssemblyPart[], list: { name: string; annotateParts: boolean }): void {
    raiseCounterTo(parts)
    this.write([...parts], list.name, list.annotateParts)
  }

  remove(id: string): void {
    const left = this.partsNow.filter((p) => p.id !== id)
    this.write(left, left.length ? undefined : '') // a list with no part left has no name either
  }

  /** Take every part out and the name of the list with them. The setting "Annotate parts" stays as it is: it is a setting of the user, independent of Clear (his decision of 29.11.2026). */
  clear(): void {
    this.write([], '')
  }

  /** "Annotate parts" for the whole list in ONE write: every part present is written as a feature named after it (`on`) or not, and so is every part added later. */
  setAnnotateAll(on: boolean): void {
    this.write(this.partsNow.map((p) => ({ ...p, unmarked: on ? undefined : true })), undefined, on)
  }

  /**
   * A part is written into the finished construct as a feature named after it (the default), or not (`unmarked`: the annotation of its source stands for it). The switch of the parts
   * list and the hand-over of a Designer block both set it here; nothing else about the part changes.
   */
  setUnmarked(id: string, unmarked: boolean): void {
    this.write(this.partsNow.map((p) => (p.id === id ? { ...p, unmarked: unmarked ? true : undefined } : p)))
  }

  /** How a part is made, where not by PCR on its template: annealed oligos or overlap extension (`undefined` takes it back to PCR). Nothing else about the part changes. */
  setMadeBy(id: string, madeBy: MadeBy | undefined): void {
    this.write(this.partsNow.map((p) => (p.id === id ? { ...p, madeBy } : p)))
  }

  rename(id: string, name: string): void {
    const others = this.partsNow.filter((p) => p.id !== id).map((p) => p.name)
    this.write(this.partsNow.map((p) => (p.id === id ? { ...p, name: uniqueName(name, others) } : p)))
  }

  reverse(id: string): void {
    this.write(this.partsNow.map((p) => (p.id === id ? reversedPart(p) : p)))
  }

  /** Move a part one place up (-1) or down (+1); the list stays a circle, so the first and the last are neighbours. */
  move(id: string, delta: -1 | 1): void {
    const list = [...this.partsNow]
    const i = list.findIndex((p) => p.id === id)
    const j = i + delta
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    this.write(list)
  }

  /** Move a part to a place in the list (the place it has once it is there: drag and drop on the ring); the list is a circle that begins at the top of the ring. */
  moveTo(id: string, to: number): void {
    const i = this.partsNow.findIndex((p) => p.id === id)
    if (i < 0 || to < 0 || to >= this.partsNow.length || to === i) return
    this.write(movedTo(this.partsNow, i, to))
  }
}

// ---- the remembered list: kept in the browser's storage, so that a restart does not lose it ----

let rememberedList: AssemblyList | null = null

/** Writes the remembered list as it always wrote the list: the parts and their sources every time, the name and the setting where the operation gave them. */
function remember(list: AssemblyList, what: Written): void {
  if (what.name) writeJSON(NAME_KEY, list.getName())
  if (what.annotate) writeRememberedAnnotateSetting(ANNOTATE_KEY, list.getAnnotate())
  const { stored, sources } = storedFormOf(list.getParts())
  writeJSON(SOURCES_KEY, sources)
  writeJSON(KEY, stored)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ASSEMBLY_PARTS_CHANGED_EVENT))
}

/** The list that is remembered between sessions (read from the storage the first time it is asked for). */
export function rememberedAssemblyList(): AssemblyList {
  if (rememberedList) return rememberedList
  const stash = readJSON<StoredSources>(SOURCES_KEY, {})
  const parts = partsOfStoredForm(readJSON<unknown>(KEY, []), stash && typeof stash === 'object' ? stash : {})
  raiseCounterTo(parts)
  const storedName = readJSON<unknown>(NAME_KEY, '')
  rememberedList = new AssemblyList({ parts, name: typeof storedName === 'string' ? storedName : '', annotate: readRememberedAnnotateSetting(ANNOTATE_KEY) }, remember)
  return rememberedList
}

/** The list of a window writes through to the remembered one, whole, so that what was changed last is what a restart brings back. */
const writeThrough = (list: AssemblyList): void => rememberedAssemblyList().adopt(list.state())

// ---- the lists of the windows ----

const listsOfWindows = new WeakMap<object, AssemblyList>()
const openWindowLists = new Set<AssemblyList>()

/** Family-aware add/replace handle registered by an open Custom cloning window while it holds 2+ family members (issue #256). */
export interface FamilyReplaceTarget {
  getMembers: () => { id: string; name: string; parts: readonly AssemblyPart[] }[]
  addToMember: (memberId: string, input: AssemblyPartInput) => { memberName: string; fresh: AssemblyPart; count: number } | null
  replaceInMember: (memberId: string, partId: string, input: AssemblyPartInput) => { memberName: string; oldName: string; fresh: AssemblyPart } | null
}
const familyTargets = new WeakMap<AssemblyList, FamilyReplaceTarget>()

/** Registers a family-replacement handler for `list` while that Custom cloning window is a family. Returns the cleanup. */
export function registerAssemblyFamilyTarget(list: AssemblyList, target: FamilyReplaceTarget): () => void {
  familyTargets.set(list, target)
  return () => {
    if (familyTargets.get(list) === target) familyTargets.delete(list)
  }
}

/** The family-replacement handler of `list`, or null when that window holds a single construct. */
export const familyTargetOf = (list: AssemblyList): FamilyReplaceTarget | null => familyTargets.get(list) ?? null

/**
 * The list of the window whose payload this is, made the first time it is asked for. `seed` is what the window opens with (the parts of a saved file, the blocks of a design); without it the FIRST window
 * takes the remembered list and a window opened beside another starts empty. The payload is the one object that the window and the Workspace both hold (the same key `toolDocuments.ts` registers under), so
 * the Workspace finds the list of a window without a table of ids. A payload that is no object (a test that renders the view without one) gets a list of its own each time.
 */
export function assemblyListOfWindow(payload: unknown, seed?: AssemblyListState): AssemblyList {
  const key = payload && typeof payload === 'object' ? (payload as object) : null
  const known = key ? listsOfWindows.get(key) : undefined
  if (known) return known
  const list = newWindowList(seed)
  if (key) listsOfWindows.set(key, list)
  return list
}

function newWindowList(seed?: AssemblyListState): AssemblyList {
  if (seed) {
    raiseCounterTo(seed.parts)
    const list = new AssemblyList({ parts: [...seed.parts], name: seed.name, annotate: seed.annotate }, writeThrough)
    list.touch()
    writeThrough(list)
    return list
  }
  const remembered = rememberedAssemblyList()
  const first = openWindowLists.size === 0
  const list = new AssemblyList(first ? remembered.state() : { parts: [], name: '', annotate: remembered.getAnnotate() }, writeThrough)
  list.touch()
  return list
}

/** The list of the window with this payload where it has one, else undefined (the Workspace asks which window holds the list a part was just added to). */
export const windowListOf = (payload: unknown): AssemblyList | undefined => (payload && typeof payload === 'object' ? listsOfWindows.get(payload as object) : undefined)

/** The window shows its list: from now on it is one of the lists a part can be added to. Returns the way to say that the window is gone. */
export function registerAssemblyWindow(list: AssemblyList): () => void {
  openWindowLists.add(list)
  return () => {
    openWindowLists.delete(list)
  }
}

/** The list of the open Custom cloning window that was used last, or null when no Custom cloning window is open (issue #256). */
export function openTargetAssemblyList(): AssemblyList | null {
  let best: AssemblyList | null = null
  for (const list of openWindowLists) if (!best || list.touchedAt > best.touchedAt) best = list
  return best
}

/** The list the old door and the maps act on: the list of the window that was used last, and where no window shows a list, the remembered one. */
export function targetAssemblyList(): AssemblyList {
  return openTargetAssemblyList() ?? rememberedAssemblyList()
}

// ---- the old door: the functions every caller outside a window uses, acting on the target list ----

export const getAssemblyParts = (): AssemblyPart[] => targetAssemblyList().getParts()
export const getAssemblyName = (): string => targetAssemblyList().getName()
export const getAnnotateParts = (): boolean => targetAssemblyList().getAnnotate()
export const setAnnotateParts = (on: boolean): void => targetAssemblyList().setAnnotateAll(on)

/**
 * Tell `onChange` whenever a list changes in this page (every write of the remembered list says so by ASSEMBLY_PARTS_CHANGED_EVENT, and every list of a window writes through to it); returns the way to stop.
 * A VIEW reads the list of its own window (`useAssemblyList`), not this; this is for what has no window.
 */
export function subscribeAssemblyParts(onChange: () => void): () => void {
  window.addEventListener(ASSEMBLY_PARTS_CHANGED_EVENT, onChange)
  return () => window.removeEventListener(ASSEMBLY_PARTS_CHANGED_EVENT, onChange)
}

export const addAssemblyPart = (input: AssemblyPartInput): AssemblyPart => targetAssemblyList().add(input)
export const replaceAssemblyPart = (id: string, input: AssemblyPartInput): AssemblyPart | null => targetAssemblyList().replacePart(id, input)
export const replaceAssemblyParts = (inputs: readonly AssemblyPartInput[], name = '', annotate?: boolean): AssemblyPart[] => targetAssemblyList().replace(inputs, name, annotate)
export const restoreAssemblyParts = (parts: readonly AssemblyPart[], list: { name: string; annotateParts: boolean }): void => targetAssemblyList().restore(parts, list)
export const removeAssemblyPart = (id: string): void => targetAssemblyList().remove(id)
export const clearAssemblyParts = (): void => targetAssemblyList().clear()
export const setAssemblyPartUnmarked = (id: string, unmarked: boolean): void => targetAssemblyList().setUnmarked(id, unmarked)
export const setAssemblyPartMadeBy = (id: string, madeBy: MadeBy | undefined): void => targetAssemblyList().setMadeBy(id, madeBy)
export const renameAssemblyPart = (id: string, name: string): void => targetAssemblyList().rename(id, name)
export const reverseAssemblyPart = (id: string): void => targetAssemblyList().reverse(id)
export const moveAssemblyPart = (id: string, delta: -1 | 1): void => targetAssemblyList().move(id, delta)
export const moveAssemblyPartTo = (id: string, to: number): void => targetAssemblyList().moveTo(id, to)

/** Test hook: forget the remembered list and every window's, so the next read goes to storage again. */
export function resetAssemblyPartsCache(): void {
  rememberedList = null
  openWindowLists.clear()
  resetPartCounter()
}
