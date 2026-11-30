// The sequence of the selected Designer block, in the REAL OVE Sequence View (enzymes/EmbeddedSequenceView.tsx, the component "Enzymes cutting here", the junction lines of Custom cloning and the
// PCR pair view use), with the annotations of the part; read only. Loaded with React.lazy by the Designer window: a static import would pull OVE's store and stylesheet into the module graph of the window,
// which the node tests cannot parse (the pattern of tools/pcr/RegionSequenceCard.tsx).
import { useMemo } from 'react'
import EmbeddedSequenceView from '../enzymes/EmbeddedSequenceView'
import { blockSequenceData } from './blockSequenceData'
import type { DesignBox } from './designTypes'

/** The view's own editor name; the window it is mounted in puts its id in front (enzymes/embeddedViewHost.ts), so two Designer windows have two views. */
export const BLOCK_VIEW_NAME = 'design-block-view'

export default function BlockSequenceView({ box, height }: { box: DesignBox; height: number }) {
  // made again only when the sequence or the orientation of the block changes (its name or colour do not change what is drawn)
  const data = useMemo(() => blockSequenceData(box), [box.part, box.direction]) // eslint-disable-line react-hooks/exhaustive-deps
  return <EmbeddedSequenceView viewName={BLOCK_VIEW_NAME} sequenceData={data as unknown as Record<string, unknown> | null} enzymeNames={[]} height={height} releaseOnUnmount />
}
