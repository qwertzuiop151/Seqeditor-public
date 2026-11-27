// Searching the module list (issue #79: "when there are 20 soon, it's hard to keep track mentally").
//
// The Tools ▾ menu is the ONE place that lists every module, so that is where the search belongs —
// no new palette, no second registry. This file is the pure half: given the items and
// a query, which ones match and WHY.
//
// The "why" is not decoration. A module is usually looked for by what it DOES, not by its name: the
// user thinking "which tool shows me band sizes" will type "gel", which appears in no module's label.
// So items carry keywords, and when a hit came from a keyword the row says which one. Showing the
// query back instead would put the same text on every row and tell the user nothing.
import type { BarItem } from './barItems'

export interface BarItemHit {
  item: BarItem
  /** Rank: lower is better. Label matches beat description matches beat keyword matches. */
  rank: number
  /** The keyword that matched, when the label itself did not — shown dimmed on the row. */
  via: string | null
}

const norm = (s: string) => s.toLowerCase().trim()

/**
 * Filter and rank the module list. An empty query returns everything in its original order, so the
 * menu without a query is exactly the menu it has always been.
 *
 * Every whitespace-separated term must match somewhere (AND), which is what makes a two-word query
 * like "primer table" useful instead of returning everything that mentions either word.
 */
export function filterBarItems(items: BarItem[], query: string): BarItemHit[] {
  const q = norm(query)
  if (!q) return items.map((item) => ({ item, rank: 0, via: null }))
  const terms = q.split(/\s+/).filter(Boolean)

  const hits: BarItemHit[] = []
  for (const item of items) {
    const label = norm(item.label)
    const title = norm(item.title)
    const keywords = (item.keywords ?? []).map(norm)

    let worst = -1
    let via: string | null = null
    let matchedAll = true
    for (const term of terms) {
      let rank = -1
      if (label.startsWith(term)) rank = 0
      else if (label.includes(term)) rank = 1
      else if (title.includes(term)) rank = 2
      else {
        const kw = keywords.find((k) => k.includes(term))
        if (kw != null) {
          rank = 3
          // Report the FIRST keyword that explained a match — the most specific thing we can say
          // about why this row is here.
          if (via == null) via = (item.keywords ?? [])[keywords.indexOf(kw)]
        }
      }
      if (rank < 0) {
        matchedAll = false
        break
      }
      worst = Math.max(worst, rank)
    }
    if (matchedAll) hits.push({ item, rank: worst, via: worst >= 3 ? via : null })
  }

  // Stable within a rank: the registry's own order is meaningful (core actions first), so equal
  // matches keep it rather than being re-shuffled alphabetically.
  return hits
    .map((h, i) => ({ h, i }))
    .sort((a, b) => a.h.rank - b.h.rank || a.i - b.i)
    .map(({ h }) => h)
}
