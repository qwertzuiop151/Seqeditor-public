// The hardcoded, shipped codon-usage tables — zero-config, offline. Tobacco chloroplast (issue #14:
// rebuilt from the 57 HIGHLY-EXPRESSED tobacco plastid CDS of NCBI NC_001879.2 — the CAI-correct
// reference per Sharp & Li 1987, replacing the diluted whole-plastome table; GC3 ~30% matches the
// native high-expresser anchor) and tobacco mitochondrion (computed from the Nicotiana tabacum
// mitogenome CDS, NCBI NC_006581.1, C->U editing-corrected).
// NOTE (2026-07-25 review): the loader for a user-supplied table exists (`loadTableTsv` in
// usageTable.ts) but NOTHING in the codon UI offers it — this is an unwired feature, not a
// shipped one. The previous version of this comment claimed "users can also load a custom TSV",
// which was not true of the built app. Wire it up or drop the loader.
import chloroplast from './tables/tobacco_chloroplast.json'
import mito from './tables/tobacco_mito.json'
import { loadTableJson, type UsageTable } from './usageTable'

interface RawTable {
  translationTable: number
  counts: Record<string, number>
  provenance?: Record<string, unknown>
}

export type CodonContext = 'chloroplast' | 'plant_mitochondrion'

export interface BuiltinTable {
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
