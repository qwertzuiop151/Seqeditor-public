// Persisted custom codon-usage tables fetched by the user from FDA CoCoPUTs, shared across all open Codon optimization windows via storedKey.
import { useSyncExternalStore } from 'react'
import { storedKey } from '../../util/storedKey'
import { ALL_CODONS } from './geneticCode'
import { makeUsageTable } from './usageTable'
import type { CodonCompartment, FetchedCodonTable } from './cocoputsFetch'

export const CUSTOM_CODON_TABLES_KEY = 'seqeditor.codon.customTables.v1'
const store = storedKey(CUSTOM_CODON_TABLES_KEY)

const VALID_COMPARTMENTS = new Set<CodonCompartment>(['genomic', 'mitochondrion', 'chloroplast', 'plastid'])

interface StoredEntry {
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
  tableId: number
  counts: Record<string, number>
}

function parseStored(raw: string): FetchedCodonTable[] {
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    const out: FetchedCodonTable[] = []
    for (const item of arr as Partial<StoredEntry>[]) {
      if (!item || typeof item.id !== 'string' || typeof item.species !== 'string' || typeof item.taxid !== 'string') continue
      if (!item.compartment || !VALID_COMPARTMENTS.has(item.compartment)) continue
      if (!item.counts || typeof item.counts !== 'object') continue
      const counts: Record<string, number> = {}
      let valid = true
      for (const c of ALL_CODONS) {
        const n = Number(item.counts[c])
        if (!Number.isFinite(n) || n < 0) {
          valid = false
          break
        }
        counts[c] = Math.floor(n)
      }
      if (!valid) continue
      const source: 'RefSeq' | 'GenBank' = item.source === 'RefSeq' ? 'RefSeq' : 'GenBank'
      const tableId = typeof item.tableId === 'number' ? item.tableId : 1
      out.push({
        id: item.id,
        label: typeof item.label === 'string' && item.label ? item.label : `${item.species} (${item.compartment})`,
        species: item.species,
        taxid: item.taxid,
        compartment: item.compartment,
        source,
        nCds: Math.max(0, Math.floor(Number(item.nCds) || 0)),
        nCodons: Math.max(0, Math.floor(Number(item.nCodons) || 0)),
        gc: Number(item.gc) || 0,
        gc3: Number(item.gc3) || 0,
        table: makeUsageTable(counts, tableId, {
          source: `FDA CoCoPUTs (${source})`,
          species: item.species,
          compartment: item.compartment,
          taxid: item.taxid,
          nGenes: Math.max(0, Math.floor(Number(item.nCds) || 0)),
        }),
      })
    }
    return out
  } catch {
    return []
  }
}

function serializeStored(entries: readonly FetchedCodonTable[]): string {
  const compact: StoredEntry[] = entries.map((e) => ({
    id: e.id,
    label: e.label,
    species: e.species,
    taxid: e.taxid,
    compartment: e.compartment,
    source: e.source,
    nCds: e.nCds,
    nCodons: e.nCodons,
    gc: e.gc,
    gc3: e.gc3,
    tableId: e.table.tableId,
    counts: e.table.counts,
  }))
  return JSON.stringify(compact)
}

export function loadCustomCodonTables(): FetchedCodonTable[] {
  return parseStored(store.read())
}

export function saveCustomCodonTable(entry: FetchedCodonTable): FetchedCodonTable[] {
  const existing = loadCustomCodonTables().filter((x) => x.id !== entry.id)
  const next = [entry, ...existing]
  store.write(serializeStored(next))
  return next
}

export function removeCustomCodonTable(id: string): FetchedCodonTable[] {
  const next = loadCustomCodonTables().filter((x) => x.id !== id)
  store.write(serializeStored(next))
  return next
}

/** Reactive list of downloaded codon-usage tables, kept in sync across all open windows. */
export function useCustomCodonTables(): FetchedCodonTable[] {
  const raw = useSyncExternalStore(store.subscribe, store.read, () => '')
  return parseStored(raw)
}
