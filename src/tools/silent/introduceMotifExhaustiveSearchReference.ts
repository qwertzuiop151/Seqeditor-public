// The exhaustive search `introduceMotif` and `canIntroduceMotif` ran until 24.11.2026 (whole-app review stage 2, cs1-07), kept as the REFERENCE the fast versions in
// silentMutation.ts are tested against: every start position, the full product of synonymous codons over the codons it touches, cheapest first, and every candidate
// checked by scanning the whole rewritten region. That is exactly right and far too slow for a coding sequence of 3 kb (seconds per chip); for a few hundred bases it
// is fine, so it stays the oracle. Nothing in the app imports this file; the tests and dev/silent-mutations/ do (an expectation is never taken from the
// code under test, so this file carries its own copy of the scan and of the helpers and imports only the genetic code and the IUPAC regex, which were not touched).
// One change from the code it was copied from: a motif written as RNA (AAUAAA) is read as DNA, U being T, as requirement cs1-09 = cs2-13 set for the app (the copy kept a literal U, which
// no base of a construct is, and so found no site of such a motif on the top strand); the reading is written out again here, one line, and not taken from the app (review finding cst-07).
import { CODON_TO_AA, synonymousCodons } from '../codon/geneticCode'
import { bpsToRegexString, reverseComplementSite } from '../../enzymes/bpsToRegex'
import type { BaseEdit, CodingRegion, SearchWindow, SilentProposal } from './silentMutation'

/** The motif as DNA: a U of a motif written as RNA is a T. */
const asDna = (typed: string): string => typed.replace(/U/gi, 'T')

function inWindow(start: number, end: number, w?: SearchWindow): boolean {
  return !w || (end >= w.from && start <= w.to)
}

function diffPositions(a: string, b: string): number[] {
  const out: number[] = []
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push(i)
  return out
}

function findMotif(seq: string, motif: string): { start: number; end: number; strand: '+' | '-' }[] {
  const s = seq.toUpperCase()
  const out: { start: number; end: number; strand: '+' | '-' }[] = []
  const rc = reverseComplementSite(motif)
  const patterns: [string, '+' | '-'][] = rc.toUpperCase() === motif.toUpperCase()
    ? [[motif, '+']]
    : [[motif, '+'], [rc, '-']]
  for (const [pat, strand] of patterns) {
    const re = new RegExp(bpsToRegexString(pat.toUpperCase()), 'i')
    for (let i = 0; i + pat.length <= s.length; i++) {
      if (re.test(s.slice(i, i + pat.length))) out.push({ start: i, end: i + pat.length - 1, strand })
    }
  }
  return out.sort((a, b) => a.start - b.start || (a.strand === '+' ? -1 : 1))
}

function codonsSpanning(start: number, end: number, codonCount: number): number[] {
  const first = Math.max(0, Math.floor(start / 3))
  const last = Math.min(codonCount - 1, Math.floor(end / 3))
  const out: number[] = []
  for (let i = first; i <= last; i++) out.push(i)
  return out
}

function codonsOf(region: CodingRegion): string[] {
  const s = region.sequence.toUpperCase()
  const out: string[] = []
  for (let i = 0; i + 3 <= s.length; i += 3) out.push(s.slice(i, i + 3))
  return out
}

function rebuild(codons: string[], trailing: string): string {
  return codons.join('') + trailing
}

function* synonymousCombinations(
  codons: string[],
  indices: number[],
): Generator<{ codons: string[]; changed: number }> {
  const options = indices.map((i) => {
    const aa = CODON_TO_AA[codons[i]]
    return aa === undefined ? [codons[i]] : synonymousCodons(aa)
  })
  const combos: { codons: string[]; changed: number }[] = []
  const walk = (k: number, acc: string[], changed: number) => {
    if (k === indices.length) {
      const next = [...codons]
      indices.forEach((idx, j) => (next[idx] = acc[j]))
      combos.push({ codons: next, changed })
      return
    }
    for (const c of options[k]) {
      walk(k + 1, [...acc, c], changed + diffPositions(codons[indices[k]], c).length)
    }
  }
  walk(0, [], 0)
  combos.sort((a, b) => a.changed - b.changed)
  for (const c of combos) yield c
}

function editsFor(
  before: string[],
  after: string[],
  indices: number[],
  regionOffset: number,
): { edits: BaseEdit[]; codonChanges: SilentProposal['codonChanges'] } {
  const edits: BaseEdit[] = []
  const codonChanges: SilentProposal['codonChanges'] = []
  for (const i of indices) {
    if (before[i] === after[i]) continue
    codonChanges.push({ index: i, from: before[i], to: after[i], aa: CODON_TO_AA[before[i]] ?? 'X' })
    for (const p of diffPositions(before[i], after[i])) {
      edits.push({ position: regionOffset + i * 3 + p, from: before[i][p], to: after[i][p] })
    }
  }
  return { edits, codonChanges }
}

/** INTRODUCE by exhaustive search: every place the motif could be created by synonymous changes alone, cheapest first. */
export function referenceIntroduceMotif(
  region: CodingRegion,
  typedMotif: string,
  limit = 50,
  window?: SearchWindow,
): SilentProposal[] {
  const motif = asDna(typedMotif)
  const codons = codonsOf(region)
  const trailing = region.sequence.toUpperCase().slice(codons.length * 3)
  const original = rebuild(codons, trailing)
  const existing = new Set(findMotif(original, motif).map((h) => `${h.start}:${h.strand}`))
  const len = motif.length
  const out: SilentProposal[] = []

  for (let start = 0; start + len <= codons.length * 3; start++) {
    const end = start + len - 1
    if (!inWindow(start, end, window)) continue
    const indices = codonsSpanning(start, end, codons.length)
    if (!indices.length) continue
    let best: SilentProposal | null = null
    for (const combo of synonymousCombinations(codons, indices)) {
      if (combo.changed === 0) continue
      const rebuilt = rebuild(combo.codons, trailing)
      const hit = findMotif(rebuilt, motif).find(
        (h) => h.start === start && !existing.has(`${h.start}:${h.strand}`),
      )
      if (!hit) continue
      const { edits, codonChanges } = editsFor(codons, combo.codons, indices, region.offset)
      best = {
        codonIndices: codonChanges.map((c) => c.index),
        edits,
        codonChanges,
        changedBases: combo.changed,
        siteStart: region.offset + start,
        siteEnd: region.offset + end,
        strand: hit.strand,
      }
      break
    }
    if (best) out.push(best)
  }
  out.sort((a, b) => a.changedBases - b.changedBases || a.siteStart - b.siteStart)
  return out.slice(0, limit)
}

/** CAN the motif be created anywhere in the window without changing the protein, as the per-codon feasibility test decided it before 24.11.2026. */
export function referenceCanIntroduceMotif(region: CodingRegion, typedMotif: string, window?: SearchWindow): boolean {
  const motif = asDna(typedMotif)
  const codons = codonsOf(region)
  if (!codons.length) return false
  const trailing = region.sequence.toUpperCase().slice(codons.length * 3)
  const original = rebuild(codons, trailing)
  const len = motif.length
  const rcMotif = reverseComplementSite(motif).toUpperCase()
  const wanted = rcMotif === motif.toUpperCase() ? [motif.toUpperCase()] : [motif.toUpperCase(), rcMotif]

  const synCache = new Map<string, string[]>()
  const synonyms = (codon: string): string[] => {
    let v = synCache.get(codon)
    if (!v) {
      const aa = CODON_TO_AA[codon]
      v = aa === undefined ? [codon] : synonymousCodons(aa)
      synCache.set(codon, v)
    }
    return v
  }

  for (let start = 0; start + len <= codons.length * 3; start++) {
    const end = start + len - 1
    if (!inWindow(start, end, window)) continue
    for (const target of wanted) {
      if (findMotif(original.slice(start, end + 1), target).some((h) => h.start === 0)) continue
      let feasible = true
      for (const ci of codonsSpanning(start, end, codons.length)) {
        const codonStart = ci * 3
        const constraints: [number, string][] = []
        for (let k = 0; k < 3; k++) {
          const abs = codonStart + k
          if (abs >= start && abs <= end) constraints.push([k, target[abs - start]])
        }
        if (!constraints.length) continue
        const ok = synonyms(codons[ci]).some((alt) =>
          constraints.every(([k, want]) => {
            const re = new RegExp(bpsToRegexString(want), 'i')
            return re.test(alt[k])
          }),
        )
        if (!ok) {
          feasible = false
          break
        }
      }
      if (feasible) return true
    }
  }
  return false
}
