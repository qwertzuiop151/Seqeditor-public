// The row of the members of a family, above the window of the construct that is on screen: one small ring for each member (FamilyRing), its name under it, the one on screen framed and in bold, then the button that
// adds the next member and the count of oligos of the whole family. A click chooses a member, a double click or F2 renames it (the name of a member that was just made is selected, so that typing replaces it:
// A project rule), the cross or Delete takes it out of the family. Pure drawing and the handling of the keys; what a choice does is the window's (CloningView.tsx).
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CHROME_TEXT } from '../../ui/chromeColors'
import { startRename } from '../../ui/startRename'
import { isActivationKey } from '../../util/keyActivate'
import { toolMuted } from '../toolWindowStyles'
import FamilyRing from './FamilyRing'

export interface FamilyStripMember {
  id: string
  name: string
  parts: readonly { id: string; name: string; bp: number }[]
  /** The ids of the parts the member before it does not have. */
  changed: ReadonlySet<string>
}

export interface FamilyStripProps {
  members: readonly FamilyStripMember[]
  activeId: string
  /** The line after the button (the count of oligos), or null where it is not known yet. */
  summary: string | null
  /** The member whose name is to be typed over: the one that was just made. */
  renameId: string | null
  onChoose: (id: string) => void
  onAdd: () => void
  onRename: (id: string, name: string) => void
  onRemove: (id: string) => void
  /** The rename mode of `renameId` is over. */
  onRenameDone: () => void
}

const iconButton = 'bp3-button bp3-minimal bp3-small'

/** The words under a ring and in its tooltip: what the member holds that the one before it does not. */
const holdsNew = (m: FamilyStripMember): string[] => m.parts.filter((p) => m.changed.has(p.id)).map((p) => p.name)

function MemberName({ member, editing, onRename, onDone, onStart }: { member: FamilyStripMember; editing: boolean; onRename: (name: string) => void; onDone: () => void; onStart: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const typed = useRef(member.name)
  useEffect(() => {
    if (!editing) return
    typed.current = member.name
    startRename(input.current)
  }, [editing, member.name])
  // the commit cannot wait for a blur: pressing the choice of another member or a button may take the focus away first
  const commit = () => {
    onRename(typed.current)
    onDone()
  }
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => () => {
    if (editing) commitRef.current()
  }, [editing])
  if (!editing)
    return (
      <span style={{ fontSize: 12, maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} onDoubleClick={onStart} title="Double click to rename">
        {member.name}
      </span>
    )
  return (
    <input
      ref={input}
      className="bp3-input bp3-small"
      aria-label={`Name of ${member.name}`}
      defaultValue={member.name}
      style={{ width: 96, fontSize: 12, textAlign: 'center' }}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => (typed.current = e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          typed.current = member.name
          onDone()
        }
      }}
    />
  )
}

export default function FamilyStrip({ members, activeId, summary, renameId, onChoose, onAdd, onRename, onRemove, onRenameDone }: FamilyStripProps) {
  const [editing, setEditing] = useState<string | null>(null)
  const editingNow = renameId ?? editing
  const done = () => {
    setEditing(null)
    if (renameId) onRenameDone()
  }
  const onKey = (m: FamilyStripMember) => (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if (isActivationKey(e)) {
      e.preventDefault()
      onChoose(m.id)
    } else if (e.key === 'F2') {
      e.preventDefault()
      setEditing(m.id)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      onRemove(m.id)
    }
  }
  return (
    <div data-family-strip="" role="radiogroup" aria-label="Constructs of the family" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10, padding: '6px 0 8px', borderBottom: '1px solid rgba(255,255,255,0.08)', flex: 'none' }}>
      <span style={{ fontWeight: 600, alignSelf: 'center' }}>Family</span>
      {members.map((m) => {
        const active = m.id === activeId
        const news = holdsNew(m)
        return (
          <div
            key={m.id}
            role="radio"
            aria-checked={active}
            tabIndex={0}
            data-family-member={m.id}
            title={news.length ? `${m.name}: differs from the construct before in ${news.join(', ')}` : m.name}
            onClick={() => onChoose(m.id)}
            onKeyDown={onKey(m)}
            style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '6px 10px 5px', borderRadius: 3, cursor: 'pointer', outline: active ? `2px solid ${CHROME_TEXT}` : '1px solid rgba(255,255,255,0.18)', fontWeight: active ? 700 : 400, opacity: active ? 1 : 0.85 }}
          >
            <FamilyRing parts={m.parts} changed={m.changed} label={`${m.name}: ${m.parts.length} parts`} />
            <MemberName member={m} editing={editingNow === m.id} onRename={(name) => onRename(m.id, name)} onDone={done} onStart={() => setEditing(m.id)} />
            {members.length > 1 && (
              <button
                type="button"
                className="bp3-button bp3-minimal bp3-small"
                aria-label={`Remove ${m.name} from the family`}
                title="Remove this construct from the family"
                style={{ position: 'absolute', top: 0, right: 0, minHeight: 16, minWidth: 16, padding: 0, lineHeight: '14px', fontSize: 14 }}
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove(m.id)
                }}
              >
                ×
              </button>
            )}
          </div>
        )
      })}
      <button type="button" className={iconButton} style={{ alignSelf: 'center' }} title="Keeps this construct as a member and continues with a copy of it" onClick={onAdd}>
        Add family member
      </button>
      {summary && <span style={{ ...toolMuted, alignSelf: 'center' }}>{summary}</span>}
    </div>
  )
}
