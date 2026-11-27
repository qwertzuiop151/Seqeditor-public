// The view of one primer pair in "Find PCR primers": the REAL OVE Sequence View, embedded (enzymes/EmbeddedSequenceView.tsx, the same
// component "Enzymes cutting here" and the junction lines of Custom cloning use). It shows the stretch from the first primer to the second as bases, the
// construct's own annotations in it, the pair's two primers as annotation bars (green forward, red reverse) and the selected region as the selection, so
// how far the product reaches beyond the region is read off the sequence itself. The data come from `regionMapData.ts`; the window the region was
// selected in is not touched. The editor state has an editor name of its own and goes with the component.
// Loaded with React.lazy by the window: a static import would pull OVE's store and stylesheet into the module graph of the tool, which the node tests cannot parse.
import { useEffect } from 'react'
import EmbeddedSequenceView from '../../enzymes/EmbeddedSequenceView'
import { useHostedEditorName } from '../../enzymes/embeddedViewHost'
import { setMapSelection } from '../../map/selection'
import type { PairMap } from './regionMapData'

export default function RegionSequenceCard({ viewName: givenName, mapData, height = 'fit' }: { viewName: string; mapData: PairMap | null; height?: number | 'fit' }) {
  // The embedded view's editor name begins with the window it is mounted in (enzymes/embeddedViewHost.ts): two PCR windows started from one
  // construct were handed the same name and shared one view. The selection below is written into THAT editor, so the name is resolved here
  // the way the view resolves it.
  const viewName = useHostedEditorName(givenName)
  // The selection is written by the host after the embedded view has put the stretch in (a child's effect runs before its parent's), through the one
  // selection writer and without taking the keyboard focus: the view is read-only.
  useEffect(() => {
    if (mapData) setMapSelection(mapData.region.start, mapData.region.end, viewName, { noFocus: true })
  }, [mapData, viewName])

  return (
    <EmbeddedSequenceView
      viewName={viewName}
      sequenceData={mapData ? (mapData.sequenceData as unknown as Record<string, unknown>) : null}
      enzymeNames={[]}
      height={height}
      fitUncapped // all rows at once: only the window scrolls, the view does not (03.11.2026: no scrolling inside a scrolling window)
      releaseOnUnmount
    />
  )
}
