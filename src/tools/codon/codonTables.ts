// The hardcoded, shipped codon-usage tables — zero-config, offline. Tobacco chloroplast (issue #14:
// rebuilt from the 57 HIGHLY-EXPRESSED tobacco plastid CDS of NCBI NC_001879.2 — the CAI-correct
// reference per Sharp & Li 1987, replacing the diluted whole-plastome table; GC3 ~30% matches the
// native high-expresser anchor), tobacco mitochondrion (computed from the Nicotiana tabacum
// mitogenome CDS, NCBI NC_006581.1, C->U editing-corrected), and Porphyridium purpureum nuclear
// (computed from all 9,898 nuclear protein-coding CDS of NCBI GCA_008690995.1).
import chloroplast from './tables/tobacco_chloroplast.json'
import mito from './tables/tobacco_mito.json'
import porphyridiumNuclear from './tables/porphyridium_nuclear.json'
import { loadTableJson, type UsageTable } from './usageTable'

interface RawTable {
  translationTable: number
  counts: Record<string, number>
  provenance?: Record<string, unknown>
}

export type CodonContext = 'chloroplast' | 'plant_mitochondrion' | 'porphyridium_nuclear'

export interface BuiltinTable {
  context: CodonContext
  label: string
  load: () => UsageTable
}

export const BUILTIN_TABLES: readonly BuiltinTable[] = [
  {
    context: 'chloroplast',
    label: 'Tobacco chloroplast (table 11)',
    load: () => loadTableJson(chloroplast as RawTable),
  },
  {
    context: 'plant_mitochondrion',
    label: 'Tobacco mitochondrion (table 1)',
    load: () => loadTableJson(mito as RawTable),
  },
  {
    context: 'porphyridium_nuclear',
    label: 'Porphyridium purpureum nuclear (table 1)',
    load: () => loadTableJson(porphyridiumNuclear as RawTable),
  },
]

export function builtinTable(context: CodonContext): UsageTable {
  const t = BUILTIN_TABLES.find((b) => b.context === context) ?? BUILTIN_TABLES[0]
  return t.load()
}
