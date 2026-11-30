// The LIST-LEVEL VALUES of a saved tool window, as ONE named block `list` next to the parts in its file (`.seqcloning`, `.seqgoldengate`): the values that belong to the whole list of parts and not to
// one part or to a choice of the window, such as the name of the product today, and the name of the list and the default for "annotate parts" when the Designer branch comes together with this one.
// They are not fields of the file's top level: each is declared ONCE, in the table of its window (`CLONING_LIST_MEMBERS`, `GOLDEN_GATE_LIST_MEMBERS`), with the value a file that lacks it reads as and the line the
// close question shows when it changes. The file's block, the reading of it (a missing member reads as its default, a member of another type is refused), the snapshot of the unsaved-changes guard and the change
// lines are all made from that table, so a new list-level value is one line in the window's block type, one line in its table and the wiring of the value itself, and no change of the file's layout.
//
// Pure: no React, no store.

export type ListValue = string | boolean

/** One member of a block: the value that a file which lacks it reads as, and the line the close question shows when it changes. */
export interface ListMember<T extends ListValue> {
  default: T
  changed: string
}

/** The members of a block type `B`, in the order the file writes them. */
export type ListMembers<B extends Record<string, ListValue>> = { [K in keyof B]-?: ListMember<B[K]> }

/** What the unsaved-changes comparison reads of a block: per member the line shown when it changes, and its value (small, plain data). */
export type ListSnapshot = ReadonlyArray<readonly [changed: string, value: ListValue]>

const keysOf = <B extends Record<string, ListValue>>(members: ListMembers<B>): (keyof B & string)[] => Object.keys(members) as (keyof B & string)[]

/** The block as a file holds it: every member, in the order of the table; one that the window did not give is its default. */
export function listBlockOf<B extends Record<string, ListValue>>(members: ListMembers<B>, given: Partial<B>): B {
  const out: Partial<B> = {}
  for (const key of keysOf(members)) out[key] = (given[key] ?? members[key].default) as B[typeof key]
  return out as B
}

/**
 * Reads the block of a file. A member that is missing reads as its default (a file saved before the member existed is a complete file); a member of another type than its default is refused with
 * `refuse`, which throws the sentence for the user (the sentence names the condition that was tested); the block itself must be an object. Members the table does not know are not read.
 */
export function readListBlock<B extends Record<string, ListValue>>(members: ListMembers<B>, raw: unknown, refuse: (what: string) => never): B {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return refuse('list')
  const given = raw as Record<string, unknown>
  const out: Partial<B> = {}
  for (const key of keysOf(members)) {
    const def = members[key].default
    const value = given[key]
    if (value === undefined) out[key] = def
    else if (typeof value === typeof def) out[key] = value as B[typeof key]
    else return refuse(`list: ${key}`)
  }
  return out as B
}

/** What the guard reads of a block. */
export function listBlockSnapshot<B extends Record<string, ListValue>>(members: ListMembers<B>, list: B): ListSnapshot {
  return keysOf(members).map((key) => [members[key].changed, list[key]] as const)
}

/** The lines of the close question for the members that differ, in the order of the table. */
export function listBlockLines(before: ListSnapshot, after: ListSnapshot): string[] {
  const lines: string[] = []
  after.forEach(([changed, value], i) => {
    const was = before[i]
    if (!was || was[0] !== changed || was[1] !== value) lines.push(changed)
  })
  return lines
}
