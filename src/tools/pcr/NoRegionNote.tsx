// The body of the Suggested and Design views while the PCR window has no region: what these views work on, how to get it, and the blue button that takes it. Before, the two views
// were greyed with the reason in a tooltip and the Manual view was 85 % blank. A file of its own: the window that uses it reaches the OVE store, which the node tests cannot load.
import type { CSSProperties } from 'react'
import { stepButton } from '../../ui/nextStep'

const box: CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, padding: 12 }

/** `canUse`: the window knows the construct it was started from, so its selection can be read; otherwise the region can only come from starting PCR on a selection. */
export default function NoRegionNote({ docTitle, canUse, onUse }: { docTitle: string; canUse: boolean; onUse: () => void }) {
  return (
    <div style={box} role="group" aria-label="Region">
      <div style={{ fontSize: 13 }}>Suggested and Design require a selected region of the construct.</div>
      <div style={{ fontSize: 13 }}>
        {canUse ? `Select a region or feature on the map of ${docTitle}.` : 'Start PCR from a selection on the map of a construct.'}
      </div>
      {canUse && (
        <button type="button" className={`${stepButton(true, false)} bp3-icon-select`} onClick={onUse}>
          Use selection of {docTitle}
        </button>
      )}
    </div>
  )
}
