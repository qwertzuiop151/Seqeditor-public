// Issue #78 — random sequence generator, registered in ../registry.ts.
//
// `needsDoc: false`: it invents a sequence rather than reading one, so it must be launchable with
// nothing open — which is exactly when a filler/spacer is usually needed.
// `singleton: true`: its state is a CONFIGURATION (length, GC, seed, sites to avoid), not a result
// belonging to one document, so running it again raises the window that already exists instead of
// discarding the settings the user just typed (the issue #59 rule, same as library search).
import type { ToolDef, ToolResult } from '../toolTypes'
import RandomSequenceView, { type RandomSequencePayload } from './RandomSequenceView'

export const randomSequenceTool: ToolDef = {
  id: 'random-sequence',
  label: 'Random sequence',
  resultKind: 'random-sequence',
  needs: { target: 'none', gate: 'none' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['random', 'spacer', 'filler', 'stuffer', 'negative control', 'GC content', 'synthetic', 'generate sequence'],
  needsDoc: false,
  singleton: true,
  run: async (): Promise<ToolResult | null> => {
    const payload: RandomSequencePayload = {}
    return { title: 'Random sequence', payload }
  },
  renderResult: (payload, api) => (
    <RandomSequenceView payload={payload as RandomSequencePayload} api={api} />
  ),
}
