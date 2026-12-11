// "Digest" as a ToolDef (issue #206, 2026-11-19): the one module for what Optimal digest, Manual
// digest and Compare digests were three modules for. Registered in ../registry.ts.
//
// Not `singleton`: the window opens on the construct it was started on, so a second construct gets
// a second window (the issue #59 rule, as for the digest windows before it).
import type { ToolDef, ToolContext, ToolResult } from '../toolTypes'
import DigestWorkbenchView, { type DigestWorkbenchPayload } from './DigestWorkbenchView'

export const digestWorkbenchTool: ToolDef = {
  id: 'digest',
  label: 'Digest',
  resultKind: 'digest-workbench',
  preferredSize: { width: 1280, height: 820 },
  needs: { target: 'one or more constructs', gate: 'construct' },
  appliesTo: (docKind) => docKind === 'sequence',
  // What the three modules were found by, together: the module is searched for by its job.
  keywords: [
    'gel',
    'bands',
    'fragment sizes',
    'restriction',
    'cut',
    'diagnostic',
    'plan a digest',
    'optimal digest',
    'manual digest',
    'compare digests',
    'cut with these enzymes',
    'my own enzymes',
    'simulate a digest',
    'check a clone',
    'tell plasmids apart',
    'distinguish',
    'compare constructs',
    'which enzyme',
  ],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    if (!ctx.sequence) {
      window.toastr?.warning('The construct contains no sequence.', 'Digest')
      return null
    }
    // Every open construct is a candidate and the one this was started on is ticked, so the window
    // opens on a result and more plasmids are one tick away. #74: always assume circular; linear is
    // an explicit choice in the window, never inherited from the file.
    const payload: DigestWorkbenchPayload = {
      candidates: ctx.openSequences.map((s) => ({ key: s.editorName, title: s.title, sequence: s.sequence, circular: true })),
      initialKeys: [ctx.editorName],
    }
    return { title: `Digest: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload) => <DigestWorkbenchView payload={payload as DigestWorkbenchPayload} />,
}
