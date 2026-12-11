// The next free numbers of an oligo list, for naming new oligos (03.11.2026): the smallest number that has nothing entered yet, in both name and
// sequence, which keeps it simple because both values are already there. A number is TAKEN when an oligo of the list has a
// name that carries it AND a sequence; a row that only holds a number (lists are pre-filled up to 1000, say) is not an oligo, and the table parser (io/oligoTable.ts) does not
// return it, so `parse.oligos` is exactly the set of taken numbers.
//
// Measured on the real lists before it was written (dev census, 03.11.2026): oDC_oligo_list_neu1.xlsx is oDC001 .. oDC199 without a gap, three digits, no suffix; the oJF list
// has several prefixes on one counter (pJF1289 and pJF1290 sit between oJF numbers), three holes (1289, 1290, 1500), numbers padded to three digits and growing past that.
// So: the prefix is the commonest one of the list, a number counts as taken for EVERY prefix (a list never holds two oligos of one number), the width is the narrowest one the
// list's own prefix uses, and the free numbers are the SMALLEST ones, ascending, taken ones skipped.
import type { Oligo } from '../../io/oligoMatch'
import { cleanBases } from '../../util/dna'

interface ListNumbering {
  /** The prefix new names get: the commonest letters before the number ("oDC"). */
  prefix: string
  /** Digits a number is padded to: the narrowest width the prefix uses in the list (oDC001 -> 3). */
  width: number
  /** Every number an oligo of the list carries, whatever its prefix. */
  taken: Set<number>
}

const NAME = /^([A-Za-z]+)(\d+)/

/**
 * The numbering of a list, or null when no oligo name is a prefix followed by a number. `alsoTaken` are the names of the rows whose sequence cell is filled with something the
 * reader does not take as an oligo (`OligoTableParse.unreadNames`: modified bases such as "-riboG", a very short sequence). Such a row has a name AND a sequence, so by the rule
 * above its number is taken, although the row is in no oligo list of the app. Found 12.11.2026: the oJF list holds oJF1500 this way, 1500 was offered as the next free
 * number, and an earlier note had called it "a real hole" from the reader's answer alone. They take numbers only; prefix and width are read from the oligos.
 */
export function numberingOf(oligos: readonly Oligo[], alsoTaken: readonly string[] = []): ListNumbering | null {
  const byPrefix = new Map<string, { count: number; width: number }>()
  const taken = new Set<number>()
  for (const o of oligos) {
    const m = NAME.exec(o.name.trim())
    if (!m) continue
    taken.add(Number(m[2]))
    const held = byPrefix.get(m[1])
    byPrefix.set(m[1], { count: (held?.count ?? 0) + 1, width: Math.min(held?.width ?? Infinity, m[2].length) })
  }
  for (const name of alsoTaken) {
    const m = NAME.exec(name.trim())
    if (m) taken.add(Number(m[2]))
  }
  if (!byPrefix.size) return null
  const [prefix, { width }] = [...byPrefix].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))[0]
  return { prefix, width, taken }
}

/**
 * The names for the new oligos of a plan, in their order. An oligo whose SEQUENCE the list already holds keeps the name it has there: it is that oligo, and numbering it again would
 * give the same bases a second number (found 03.11.2026: four oligos that were in the list as oDC200 to oDC203 were renamed oDC204 to oDC207 by a second "Number oligos", because
 * 200 to 203 counted as taken). Only the others take the next free numbers, one per distinct sequence. null when there is something to number and no oligo name of the list is a
 * prefix followed by a number. `reused` counts the oligos that kept a name. `alsoTaken`: see `numberingOf`.
 */
export function namesForNew(list: readonly Oligo[], news: ReadonlyArray<{ sequence: string }>, alsoTaken: readonly string[] = [], otherActiveOligos: readonly Oligo[] = []): { names: string[]; reused: number } | null {
  // the bases of a cell as the app's own reader takes them (5'-...-3', digits, dashes and spaces go, U is T): a list cell and a plan oligo with the same bases are one oligo.
  // The chosen list wins if both hold the sequence; any other active loaded oligo table still protects existing oligos from being re-numbered.
  const norm = cleanBases
  const held = new Map<string, string>()
  for (const o of list) if (!held.has(norm(o.sequence))) held.set(norm(o.sequence), o.name)
  for (const o of otherActiveOligos) if (!held.has(norm(o.sequence))) held.set(norm(o.sequence), o.name)
  const fresh = [...new Set(news.map((n) => norm(n.sequence)).filter((k) => !held.has(k)))]
  const given = new Map<string, string>()
  if (fresh.length) {
    const numbering = numberingOf(list, alsoTaken)
    if (!numbering) return null
    const names = nextNames(numbering, fresh.length)
    fresh.forEach((k, i) => given.set(k, names[i]))
  }
  let reused = 0
  const names = news.map((n) => {
    const k = norm(n.sequence)
    if (held.has(k)) {
      reused++
      return held.get(k)!
    }
    return given.get(k)!
  })
  return { names, reused }
}

/** The `count` smallest free numbers of the list as names, ascending ("oDC200", "oDC201", ...). */
export function nextNames(numbering: ListNumbering, count: number): string[] {
  const out: string[] = []
  for (let n = 1; out.length < count; n++) {
    if (numbering.taken.has(n)) continue
    out.push(numbering.prefix + String(n).padStart(numbering.width, '0'))
  }
  return out
}
