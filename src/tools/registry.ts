// The tool registry — the ONE place the Workspace learns which tools exist. Adding a tool = build
// `src/tools/<id>/` behind the ToolDef interface and add it to TOOL_REGISTRY here. Nothing else in
// the workspace changes (modular design decision, 2026-07-16).
import type { ToolDef } from './toolTypes'
import { digestWorkbenchTool } from './digest/digestWorkbenchTool'
import { codonTool } from './codon/codonTool'
import { pcrTool } from './pcr/pcrTool'
import { gcTool } from './gc/gcTool'
import { structureTool } from './structure/structureTool'
import { rnaFoldTool } from './rnafold/rnaFoldTool'
import { randomSequenceTool } from './random/randomTool'
import { silentMutationsTool } from './silent/silentTool'
import { librarySearchTool } from '../search/librarySearchTool'
import { alignTool } from '../align/alignTool'
import { goldenGateTool } from './goldengate/goldenGateTool'
import { customCloningTool } from './cloning/customCloningTool'
import { linearMapTool } from './linearmap/linearMapTool'

export const TOOL_REGISTRY: ToolDef[] = [
  // issue #206 (2026-11-19): ONE digest module. Optimal digest, Manual digest and Compare digests went into it and were removed the same day.
  digestWorkbenchTool,
  codonTool,
  silentMutationsTool,
  // 2026-11-19: ONE PCR module. "PCR specificity check" and "Find PCR primers" went into it.
  pcrTool,
  gcTool,
  // issue #217 (2026-11-25): folding free energy of a sliding window, aligned with the features like the GC profile
  structureTool,
  // 2026-12-07: the structure of ONE selected region as the RNAfold web server shows it (structures, base-pair probabilities, mountain plot)
  rnaFoldTool,
  randomSequenceTool,
  alignTool,
  librarySearchTool,
  goldenGateTool,
  // released as work in progress on 2026-10-29: one version for everybody (src/devModules.ts)
  customCloningTool,
  // 2026-11-19, work in progress: a one-slide PowerPoint linear map, features chosen by clicking
  linearMapTool,
]

/** Tools that can run on a given document kind (e.g. 'sequence'). */
export function toolsForDoc(docKind: string): ToolDef[] {
  return TOOL_REGISTRY.filter((t) => t.appliesTo(docKind))
}

/** The tool that owns a given result-window kind (for rendering a tool window). */
export function toolByResultKind(kind: string): ToolDef | undefined {
  return TOOL_REGISTRY.find((t) => t.resultKind === kind)
}
