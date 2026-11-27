import { lazy, Suspense } from 'react'
import Workspace from './workspace/Workspace'
import { ConfirmProvider } from './workspace/confirmService'
import { PromptProvider } from './workspace/promptService'

// Dev escape hatch: /?spike=two = the two-editor de-risk harness.
//
// There used to be a second one, /?single, rendering a pre-MDI single-window EditorShell "while
// multi-window stabilises". Multi-window IS the app now, and that shell had drifted into a stale
// twin of DocPane — no delete guards, no BLAST, no FindPopup — while still being
// compiled into every build. A wrong copy that looks like the real thing costs more than it saves;
// removed 2026-07-25 together with io/OpenButton, which existed only for it.
// A third, /?gelscore, existed for a few hours on 2026-07-28: five candidate digest scorings, the
// same five gels ranked by each, side by side. It existed to make ONE decision (issue #75), the
// decision was made, and it was deleted the same day rather than left to rot. The comparison is in
// the git history under src/spike/gelScoring*.
// A fourth, /?spike=alignviews (2026-08-16): the two candidate alignment windows — OVE's own
// AlignmentView vs SeqAligner's ported panel — on the same real data (pDC070 + KFI556-563). It
// exists to make ONE decision (which view the alignment feature gets) and goes the same way as
// gelScoring once that decision is made. See src/spike/alignmentViews/.
//
// Both are DEV-ONLY, and the `import.meta.env.DEV ?` below is what makes that true of the BUILD and
// not only of the routing: Vite replaces DEV with `false` in production, the dead branch is dropped,
// and with it the dynamic import — so the spike chunks never reach dist/ or the exe. Declared
// unconditionally, they were emitted and shipped even though no route could reach them (found in
// the 2026-09-27 sweep; `src/spikesNotShipped.test.ts` pins it).
const TwoEditors = import.meta.env.DEV ? lazy(() => import('./spike/TwoEditors')) : null
const AlignmentSpike = import.meta.env.DEV ? lazy(() => import('./spike/alignmentViews/AlignmentSpikePage')) : null

// App root: the multi-window workspace (BL-01). Each opened file gets its own
// draggable window; one shared top bar acts on the focused window.
export default function App() {
  if (import.meta.env.DEV && TwoEditors && AlignmentSpike) {
    const q = new URLSearchParams(window.location.search)
    if (q.get('spike') === 'two')
      return (
        <Suspense fallback={<div style={{ color: '#fff', padding: 20 }}>loading spike…</div>}>
          <TwoEditors />
        </Suspense>
      )
    if (q.get('spike') === 'alignviews')
      return (
        <Suspense fallback={<div style={{ color: '#fff', padding: 20 }}>loading spike…</div>}>
          <AlignmentSpike />
        </Suspense>
      )
  }
  return (
    <ConfirmProvider>
      <PromptProvider>
        <Workspace />
      </PromptProvider>
    </ConfirmProvider>
  )
}
