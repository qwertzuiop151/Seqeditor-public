// The hardcoded, shipped codon-usage tables — zero-config, offline. Tobacco chloroplast (issue #14:
// rebuilt from the 57 HIGHLY-EXPRESSED tobacco plastid CDS of NCBI NC_001879.2 — the CAI-correct
// reference per Sharp & Li 1987, replacing the diluted whole-plastome table; GC3 ~30% matches the
// native high-expresser anchor) and tobacco mitochondrion (computed from the Nicotiana tabacum
// mitogenome CDS, NCBI NC_006581.1, C->U editing-corrected).
import chloroplast from './tables/tobacco_chloroplast.json'
import mito from './tables/tobacco_mito.json'
import { loadTableJson, type UsageTable } from './usageTable'

interface RawTable {
  translationTable: number
  counts: Record<string, number>
  provenance?: Record<string, unknown>
}

export type CodonContext = 'chloroplast' | 'plant_mitochondrion'

interface BuiltinTable {
  context: CodonContext
  label: string
  load: () => UsageTable
}

const BUILTIN_TABLES: BuiltinTable[] = [
  {
    context: 'chloroplast',
    label: 'Tobacco chloroplast (NCBI table 11)',
    load: () => loadTableJson(chloroplast as RawTable),
  },
  {
    context: 'plant_mitochondrion',
    label: 'Tobacco mitochondrion (NCBI table 1)',
    load: () => loadTableJson(mito as RawTable),
  },
]

export function builtinTable(context: CodonContext): UsageTable {
  const t = BUILTIN_TABLES.find((b) => b.context === context) ?? BUILTIN_TABLES[0]
  return t.load()
}
