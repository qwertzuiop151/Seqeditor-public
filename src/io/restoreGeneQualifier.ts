// GenBank fidelity S3b — put /gene back.
//
// `genbankToJson` uses a feature's /label, and failing that its /gene, as the feature NAME, and then
// drops that qualifier from `notes`. On export the name is written back as /label, so a file that
// said `/gene="nad2"` comes back saying `/label="nad2"`: the name survives, the STATEMENT does not.
// /gene is not decoration — it is the qualifier that ties a CDS, its exons and its mRNA together,
// and NCBI records lean on it. Measured across the 188 GenBank files here: 14 906 /gene in the files,
// 113 surviving in `notes`, i.e. 14 793 lost. It is the single largest remaining loss.
//
// The restore can only ever put back what the file actually contains: it collects the (feature key,
// /gene value) pairs present in the TEXT, and adds `notes.gene` to a parsed feature only when its own
// type and name match such a pair. So it cannot invent a /gene for a feature that never had one, and
// it does not touch a feature that already carries one.
//
// Matching on (type, name) rather than on position is deliberate. The name IS the /gene value here,
// which is what makes the pair self-validating; reconstructing the original location string from
// parsed 0-based coordinates would have to re-derive join/complement/fuzzy syntax and would be wrong
// exactly for the complicated features that matter most.

/** Key for the (feature key, /gene value) set. TAB, explicitly: a literal separator typed inline
 *  once landed here as a NUL byte, which git reports as "binary file" and grep skips silently. */
function pairKey(featureKey: string, gene: string): string {
  return `${featureKey.toLowerCase()}	${gene}`
}

export interface FeatureLike {
  type?: string
  name?: string
  notes?: Record<string, unknown>
}

/** The (feature key, /gene value) pairs a GenBank text actually states. */
export function geneQualifiersInText(text: string): Set<string> {
  const pairs = new Set<string>()
  if (!text.includes('FEATURES')) return pairs
  const body = text.split('FEATURES')[1].split(/\nORIGIN/)[0]
  // A feature block starts at a 5-space-indented key; its qualifiers follow, more deeply indented.
  for (const block of body.split(/\n(?=\s{5}\S)/)) {
    const key = /^\s{5}(\S+)/.exec(block)?.[1]
    if (!key) continue
    const gene = /^\s+\/gene="?([^"\n]*)"?/m.exec(block)?.[1]
    if (gene) pairs.add(pairKey(key, gene))
  }
  return pairs
}

/**
 * Add `notes.gene` back to every parsed feature whose type+name matches a /gene the text states.
 * Mutates `features` in place (they are freshly parsed objects) and returns how many were restored.
 */
export function restoreGeneQualifier(text: string, features: FeatureLike[]): number {
  const pairs = geneQualifiersInText(text)
  if (pairs.size === 0) return 0
  let restored = 0
  for (const f of features) {
    if (!f?.name || !f.type) continue
    if (f.notes && 'gene' in f.notes) continue
    if (!pairs.has(pairKey(f.type, f.name))) continue
    f.notes = { ...f.notes, gene: [f.name] }
    restored++
  }
  return restored
}
