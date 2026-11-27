// "Avoid these sites" for codon optimization — resolving what the user typed into DNA motifs.
//
// Why this exists (2026-07-26): `forbiddenMotifConstraint` had been built and tested but was
// wired to nothing, so the optimizer could not be told to keep a chosen restriction site out of its
// result. Rewriting synonymous codons is exactly the right tool for that — the protein is unchanged.
//
// No enzyme or enzyme class is privileged here: the user names whatever
// their experiment needs, and every enzyme in the database is reachable the same way.
//
// Pure on purpose: the enzyme DATABASE is passed in, so this is testable without the OVE/store graph.
// The recognition site is the motif; `forbiddenMotifConstraint` already searches BOTH strands, so a
// non-palindromic site like GGTCTC is covered in either orientation without listing its complement.
import type { Enzyme } from '../../enzymes/enzymeTypes'

/** One thing to avoid: the DNA motif plus how to name it to the user. */
export interface AvoidMotif {
  /** Upper-case IUPAC motif, e.g. "GGTCTC". */
  motif: string
  /** What to call it: an enzyme name where it came from one, else the motif itself. */
  label: string
  /** True when this came from the enzyme database (a site), false for a typed motif. */
  fromEnzyme: boolean
}

const IUPAC_LETTERS = /^[ACGTURYSWKMBDHVN]+$/i

/**
 * The fewest SPECIFIC bases (A, C, G, T or U, not an ambiguity code) a motif holds. A recognition site has at least four: the shortest site of the enzyme database is a four-cutter,
 * measured over all 353 enzymes. Three IUPAC letters are no site, they are most often the start of an enzyme name typed in part ("Bsa", "Bam", "Sma": B, S, M, A, H are ambiguity
 * codes), which was accepted as a motif that matched about one position in seven; 115 of the 353 names have such a prefix (review finding cs1-03 = cs2-09).
 */
export const MIN_SPECIFIC_BASES = 4

/** Is this a motif we can search for at all? (IUPAC letters only, and specific enough to be a site.) */
export function isValidMotif(text: string): boolean {
  const t = text.trim()
  return IUPAC_LETTERS.test(t) && [...t.toUpperCase()].filter((c) => 'ACGTU'.includes(c)).length >= MIN_SPECIFIC_BASES
}

/**
 * Resolve one user token — an enzyme name or a raw motif — against the enzyme database.
 *
 * Enzyme names win over raw motifs: "BsaI" is not a DNA string anyway, and a name the database knows
 * carries the site AND the label the user recognises. Returns null when it is neither, so the caller
 * can say so instead of silently adding something that matches nothing.
 */
export function resolveAvoidToken(token: string, enzymes: Enzyme[]): AvoidMotif | null {
  const t = token.trim()
  if (!t) return null
  const hit = enzymes.find((e) => e.name.toLowerCase() === t.toLowerCase())
  if (hit) {
    const site = (hit.site || '').toUpperCase()
    // A site that is not plain IUPAC (or is absurdly short) cannot be searched for; better to reject
    // it than to add a chip that quietly never matches.
    if (!isValidMotif(site)) return null
    return { motif: site, label: hit.name, fromEnzyme: true }
  }
  if (isValidMotif(t)) return { motif: t.toUpperCase(), label: t.toUpperCase(), fromEnzyme: false }
  return null
}

/** De-duplicate by MOTIF (two enzymes can share a site — keep the first label, mention neither twice). */
export function mergeAvoidMotifs(list: AvoidMotif[]): AvoidMotif[] {
  const out: AvoidMotif[] = []
  const seen = new Set<string>()
  for (const m of list) {
    if (seen.has(m.motif)) continue
    seen.add(m.motif)
    out.push(m)
  }
  return out
}

/** The `labels` map `forbiddenMotifConstraint` uses to name a violation after the enzyme. */
export function labelMap(list: AvoidMotif[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of list) out[m.motif] = m.label
  return out
}

// --- persistence -------------------------------------------------------------------------------
// The avoid list is a standing preference (a lab tends to reuse the same enzymes for years), so it
// survives sessions — but it is per-user config, not document data, so localStorage is the right home
// and a parse failure must never break the tool.
export const AVOID_MOTIFS_KEY = 'seqeditor.codon.avoidMotifs.v1'
// The random sequence generator (issue #78) keeps its OWN list under a second key. Sharing one list
// looked tempting — a lab reuses the same enzymes — but the two lists mean different things: the
// codon list is "sites this coding region must not contain", the generator list is "sites this filler
// must not contain", and silently editing one from the other would be a surprise, not a convenience.
export const RANDOM_AVOID_MOTIFS_KEY = 'seqeditor.random.avoidMotifs.v1'
// Silent mutations (issue #81) keeps a THIRD list, for the same reason: "the site I want gone from
// this CDS" / "the site I want put in as a screening marker" is a different statement again from
// either of the two above, and the tool switches between those two meanings itself.
export const SILENT_MOTIFS_KEY = 'seqeditor.silent.motifs.v1'

export function loadAvoidMotifs(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = safeStorage(),
  key: string = AVOID_MOTIFS_KEY,
): AvoidMotif[] {
  try {
    const raw = storage?.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return mergeAvoidMotifs(
      parsed
        .filter((m): m is AvoidMotif => !!m && typeof m.motif === 'string' && isValidMotif(m.motif))
        .map((m) => ({ motif: m.motif.toUpperCase(), label: String(m.label || m.motif), fromEnzyme: !!m.fromEnzyme })),
    )
  } catch {
    return []
  }
}

export function saveAvoidMotifs(
  list: AvoidMotif[],
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = safeStorage(),
  key: string = AVOID_MOTIFS_KEY,
): void {
  try {
    storage?.setItem(key, JSON.stringify(list))
  } catch {
    /* private mode / quota — the feature still works for this session */
  }
}

function safeStorage(): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage
}
