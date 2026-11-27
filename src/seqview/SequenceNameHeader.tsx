// BL-15 — show the loaded sequence's NAME. Reads sequenceData.name straight from
// OVE's slice; renders nothing until a sequence is open (the empty-state overlay
// covers that case).
import { useEditorSlice } from './useEditorSlice'

export default function SequenceNameHeader() {
  const { sequenceData } = useEditorSlice()
  const name = sequenceData?.name?.trim()
  if (!sequenceData?.sequence || !name) return null
  return (
    <div className="sv-name" title={name}>
      <span className="sv-name__label">Sequence</span>
      <span className="sv-name__value">{name}</span>
    </div>
  )
}
