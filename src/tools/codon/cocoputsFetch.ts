// Live search and download of organism codon-usage tables from FDA HIVE-CUTs / CoCoPUTs (dnahive.fda.gov).
// Supports keyword search (organism name or NCBI TaxID) across genomic/nuclear, mitochondrion, chloroplast, and plastid compartments.
import { ALL_CODONS } from './geneticCode'
import { makeUsageTable, type UsageTable } from './usageTable'

export type CodonCompartment = 'genomic' | 'mitochondrion' | 'chloroplast' | 'plastid'

export interface CompartmentOption {
  id: CodonCompartment
  label: string
  shortLabel: string
  /** Single-letter organelle code used by CoCoPUTs `ionCodonDB` (`type=t<R|G><code>`). */
  code: 'G' | 'M' | 'C' | 'P'
}

export const CODON_COMPARTMENTS: readonly CompartmentOption[] = [
  { id: 'genomic', label: 'Nuclear / Genomic', shortLabel: 'nuclear/genomic', code: 'G' },
  { id: 'mitochondrion', label: 'Mitochondrion', shortLabel: 'mitochondrion', code: 'M' },
  { id: 'chloroplast', label: 'Chloroplast', shortLabel: 'chloroplast', code: 'C' },
  { id: 'plastid', label: 'Plastid', shortLabel: 'plastid', code: 'P' },
]

export interface CocoputsSpeciesHit {
  taxid: string
  name: string
  compartment: CodonCompartment
  source: 'RefSeq' | 'GenBank'
}

export interface FetchedCodonTable {
  id: string
  label: string
  species: string
  taxid: string
  compartment: CodonCompartment
  source: 'RefSeq' | 'GenBank'
  nCds: number
  nCodons: number
  gc: number
  gc3: number
  table: UsageTable
}

const BASE = 'https://dnahive.fda.gov/dna.cgi'
const FALLBACK_OBJ_ID = '537'

let cachedObjId: string | null = null

type TextFetcher = (url: string) => Promise<string>

function nativeFetcher(): TextFetcher {
  const native = (typeof window !== 'undefined' ? (window as unknown as { seqEditorNative?: { fetchCocoputs?: TextFetcher } }).seqEditorNative : undefined)
  if (native && typeof native.fetchCocoputs === 'function') return (url) => native.fetchCocoputs!(url)
  return async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`CoCoPUTs returned HTTP ${res.status}.`)
    return await res.text()
  }
}

/** Resolves the current CoCoPUTs database object ID once per session (falling back to the standing ID if unavailable). */
async function resolveObjId(fetchText: TextFetcher): Promise<string> {
  if (cachedObjId) return cachedObjId
  try {
    const raw = (await fetchText(`${BASE}?cmdr=objQry&qry=alloftype(%22svc-codon-usage%22)[0]`)).trim()
    if (/^\d+$/.test(raw)) {
      cachedObjId = raw
      return raw
    }
  } catch {
    // Fall back to the standing CoCoPUTs object ID.
  }
  return FALLBACK_OBJ_ID
}

/** Parses `taxid,assembly,name` rows returned by CoCoPUTs `ionCodonDB`. Pure. */
export function parseCocoputsSearchCsv(text: string, source: 'RefSeq' | 'GenBank', compartment: CodonCompartment): CocoputsSpeciesHit[] {
  const out: CocoputsSpeciesHit[] = []
  const seen = new Set<string>()
  const lines = text.split(/\r?\n/)
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const c1 = line.indexOf(',')
    const c2 = c1 >= 0 ? line.indexOf(',', c1 + 1) : -1
    if (c1 < 0 || c2 < 0) continue
    const taxid = line.slice(0, c1).trim().replace(/^"|"$/g, '')
    const name = line.slice(c2 + 1).trim().replace(/^"|"$/g, '')
    if (!taxid || taxid === '0' || !name || name === '0') continue
    if (seen.has(taxid)) continue
    seen.add(taxid)
    out.push({ taxid, name, compartment, source })
  }
  return out
}

/** Merges RefSeq + GenBank species hits (deduplicated by TaxID, preferring RefSeq) and ranks best matches first. Pure. */
export function mergeAndRankSpeciesHits(query: string, refseqHits: readonly CocoputsSpeciesHit[], genbankHits: readonly CocoputsSpeciesHit[]): CocoputsSpeciesHit[] {
  const byTaxid = new Map<string, CocoputsSpeciesHit>()
  for (const h of refseqHits) byTaxid.set(h.taxid, h)
  for (const h of genbankHits) if (!byTaxid.has(h.taxid)) byTaxid.set(h.taxid, h)
  const q = query.trim().toLowerCase()
  const score = (h: CocoputsSpeciesHit): number => {
    const n = h.name.toLowerCase()
    if (h.taxid === q || n === q) return 0
    if (n.startsWith(q)) return 1
    if (n.includes(q)) return 2
    return 3
  }
  return [...byTaxid.values()].sort(
    (a, b) => score(a) - score(b) || (a.source === b.source ? 0 : a.source === 'RefSeq' ? -1 : 1) || a.name.length - b.name.length || a.name.localeCompare(b.name),
  )
}

/** Parses `id,value` CSV returned by CoCoPUTs `ionTaxidCollapseExt` into counts and summary metrics. Pure. */
export function parseCocoputsCodonCsv(text: string): { counts: Record<string, number>; nCds: number; nCodons: number; gc: number; gc3: number } {
  const kv = new Map<string, string>()
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const comma = line.indexOf(',')
    if (comma < 0) continue
    const k = line.slice(0, comma).trim().replace(/^"|"$/g, '')
    const v = line.slice(comma + 1).trim().replace(/^"|"$/g, '')
    kv.set(k, v)
  }
  const counts: Record<string, number> = {}
  let total = 0
  for (const codon of ALL_CODONS) {
    const n = Number(kv.get(codon))
    if (!Number.isFinite(n) || n < 0) throw new Error(`Incomplete codon table from CoCoPUTs (missing ${codon}).`)
    const rounded = Math.round(n)
    counts[codon] = rounded
    total += rounded
  }
  if (total <= 0) throw new Error('CoCoPUTs returned zero codons for this entry.')
  const nCds = Math.max(0, Math.round(Number(kv.get('#CDS')) || 0))
  const nCodons = Math.max(total, Math.round(Number(kv.get('#codon')) || total))
  const gc = Number(kv.get('GC%')) || 0
  const gc3 = Number(kv.get('GC3%')) || 0
  return { counts, nCds, nCodons, gc, gc3 }
}

/** Minimum query length for non-numeric organism name searches (CoCoPUTs requires >= 3 characters). */
export const MIN_SPECIES_QUERY_LEN = 3

/** Searches FDA CoCoPUTs for organisms matching `query` (name substring or numeric TaxID) in `compartment`. */
export async function searchCocoputsSpecies(
  query: string,
  compartment: CodonCompartment,
  fetchText: TextFetcher = nativeFetcher(),
): Promise<CocoputsSpeciesHit[]> {
  const q = query.trim()
  const isTaxid = /^\d+$/.test(q)
  if (!isTaxid && q.length < MIN_SPECIES_QUERY_LEN) {
    throw new Error(`Enter at least ${MIN_SPECIES_QUERY_LEN} characters of an organism name or a numeric NCBI TaxID.`)
  }
  const comp = CODON_COMPARTMENTS.find((c) => c.id === compartment) ?? CODON_COMPARTMENTS[0]
  const objId = await resolveObjId(fetchText)
  const makeUrl = (src: 'R' | 'G') => {
    const p = new URLSearchParams({
      cmd: 'ionCodonDB',
      ionCodon: 'ionCodon/ionCodon.ion',
      id: objId,
      type: `t${src}${comp.code}`,
      raw: '1',
      regex: '1',
    })
    if (isTaxid) p.set('taxid', q)
    else p.set('name', q)
    return `${BASE}?${p.toString()}`
  }
  const [refRes, gbRes] = await Promise.allSettled([fetchText(makeUrl('R')), fetchText(makeUrl('G'))])
  if (refRes.status === 'rejected' && gbRes.status === 'rejected') {
    throw new Error(`Could not reach FDA CoCoPUTs: ${(refRes.reason as Error)?.message ?? 'network error'}`)
  }
  const refHits = refRes.status === 'fulfilled' ? parseCocoputsSearchCsv(refRes.value, 'RefSeq', compartment) : []
  const gbHits = gbRes.status === 'fulfilled' ? parseCocoputsSearchCsv(gbRes.value, 'GenBank', compartment) : []
  return mergeAndRankSpeciesHits(q, refHits, gbHits).slice(0, 40)
}

/** Downloads the 64-codon usage table for a single CoCoPUTs search hit. */
export async function fetchCocoputsTable(
  hit: CocoputsSpeciesHit,
  fetchText: TextFetcher = nativeFetcher(),
): Promise<FetchedCodonTable> {
  const objId = await resolveObjId(fetchText)
  const p = new URLSearchParams({
    cmd: 'ionTaxidCollapseExt',
    svcType: 'svc-codon-usage',
    objId,
    fileSource: hit.source === 'RefSeq' ? 'Refseq_species.tsv' : 'genbank_species.tsv',
    plen: '3',
    taxid: hit.taxid,
    filterInColName: JSON.stringify(['Organelle']),
    filterIn: JSON.stringify([hit.compartment]),
    raw: '1',
  })
  if (hit.source === 'RefSeq') p.set('searchDeep', 'true')
  const csv = await fetchText(`${BASE}?${p.toString()}`)
  const parsed = parseCocoputsCodonCsv(csv)
  const tableId = hit.compartment === 'chloroplast' || hit.compartment === 'plastid' ? 11 : 1
  const compOpt = CODON_COMPARTMENTS.find((c) => c.id === hit.compartment)
  const compLabel = compOpt?.shortLabel ?? hit.compartment
  const id = `custom:${hit.taxid}:${hit.compartment}`
  const label = `${hit.name} (${compLabel})`
  const table = makeUsageTable(parsed.counts, tableId, {
    source: `FDA CoCoPUTs (${hit.source})`,
    species: hit.name,
    compartment: hit.compartment,
    taxid: hit.taxid,
    nGenes: parsed.nCds,
  })
  return {
    id,
    label,
    species: hit.name,
    taxid: hit.taxid,
    compartment: hit.compartment,
    source: hit.source,
    nCds: parsed.nCds,
    nCodons: parsed.nCodons,
    gc: parsed.gc,
    gc3: parsed.gc3,
    table,
  }
}
