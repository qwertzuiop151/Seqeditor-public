// What the Custom cloning window says while it holds no part, and while it holds one. The window is opened from a tile or the Tools menu with nothing in it, and parts only come from
// the maps of constructs (right-click: Add to Custom cloning, called Add to assembly until 29.11.2026), a way that is not visible anywhere else; the old line was a muted 12 px sentence in a window 2000 px wide ("No parts yet. Right-click a selection or
// a feature on a map and choose Add to assembly.") and was replaced by another sentence as soon as one part existed. Now one sentence says how parts are added, and the one thing that can be pressed (to open a
// construct) is the blue button of the next required step. The wording is impersonal and short, as in commercial lab software: no numbered steps where a labelled button carries the first one.
import { focusQuickOpen } from '../../workspace/quickOpenFocus'
import { stepButton } from '../../ui/nextStep'

/** The empty window: how parts are added, and the button that opens a construct. */
export function NoPartsYet() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6, fontSize: 13 }}>
      <div>Parts are added from the map of an open construct: right-click a selection or feature and choose Add to Custom cloning.</div>
      {/* A way for the user's own data to come in (a construct is opened): it puts the caret in the field of the top bar, where a file or a name is entered. */}
      <button type="button" className={`${stepButton(true, false)} bp3-icon-document-open`} onClick={() => void focusQuickOpen()}>
        Open a construct…
      </button>
    </div>
  )
}

/** One part: what is missing for a plan, and how another part is added. */
export function OnePartSoFar() {
  return <div style={{ fontSize: 13 }}>1 part. At least two parts close into a circle; add another with Add to Custom cloning in the right-click menu of a selection or feature on a map.</div>
}
