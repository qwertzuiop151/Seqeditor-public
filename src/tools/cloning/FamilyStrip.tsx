// The TABS of a family, above the page that is on screen: the tab "Family" FIRST, before the constructs (his word 09.12.2026), whose page holds what belongs to the whole family and to no single
// construct (FamilyPage.tsx), and then one tab for every construct (a small ring, its name under it; its page is the page of the construct). The tab on screen is framed and in bold. A click chooses a tab, a double click or F2 renames a construct (the name of a construct
// that was just made is selected, so that typing replaces it: a project rule), the cross or Delete takes it out of the family; the button after the constructs adds the next one. While the next required step
// of the oligo chain (an oligo table to add or choose, oligos to number or to write) lies on the page of the family and a page of a construct is on screen, the word on the tab Family is the blue of the
// main action (the blue marks the one next step and moves with the state). Pure drawing and the handling of the keys; what a choice does is the window's (CloningView.tsx).
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CHROME_TEXT } from '../../ui/chromeColors'
import { PART_FILL } from '../../ui/ringDrawing'
import { startRename } from '../../ui/startRename'
import { isActivationKey } from '../../util/keyActivate'
import FamilyRing from './FamilyRing'

export interface FamilyStripMember {
  id: string
  name: string
  parts: readonly { id: string; name: string; bp: number }[]
  /** The ids of the parts the member before it does not have. */
  changed: ReadonlySet<string>
}

/** Which page is on screen: the page of the construct `activeId`, or the page of the family. */
export type FamilyView = 'member' | 'family'

export interface FamilyStripProps {
  members: readonly FamilyStripMember[]
  activeId: string
  view: FamilyView
  /** The next required step of the oligo chain lies on the page of the family (and that page is not on screen): the tab says so in the blue of the main action. */
  familyNext?: boolean
  /** The member whose name is to be typed over: the one that was just made. */
  renameId: string | null
  onChoose: (id: string) => void
  onShowFamily: () => void
  onAdd: () => void
  onRename: (id: string, name: string) => void
  onRemove: (id: string) => void
  /** The rename mode of `renameId` is over. */
  onRenameDone: () => void
}

const iconButton = 'bp3-button bp3-minimal bp3-small'

/** The blue of the main action (`bp3-intent-primary` in the dark theme): the word of the tab that holds the next step. */
const NEXT_STEP_BLUE = '#2d72d2'

/** The words in the tooltip of a tab: what the member holds that the one before it does not. */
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

/** The picture on the tab of the family: three rings together, the way the rings of the members stand beside each other (a shape that needs no word). The size is that of the ring of a member. */
function FamilyGlyph({ side = 75 }: { side?: number }) {
  const r = side * 0.215
  const stroke = side * 0.075
  const c = side / 2
  return (
    <svg width={side} height={side} viewBox={`0 0 ${side} ${side}`} role="img" aria-label="The constructs together" style={{ display: 'block', flex: 'none' }}>
      {[
        [c - r * 1.05, c - r * 0.8],
        [c + r * 1.05, c - r * 0.8],
        [c, c + r * 1.0],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="none" stroke={PART_FILL} strokeWidth={stroke} />
      ))}
    </svg>
  )
}

export default function FamilyStrip({ members, activeId, view, familyNext, renameId, onChoose, onShowFamily, onAdd, onRename, onRemove, onRenameDone }: FamilyStripProps) {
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
  const tab = (on: boolean) => ({
    position: 'relative' as const,
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'center',
    gap: 4,
    padding: '6px 10px 5px',
    borderRadius: 3,
    cursor: 'pointer',
    // a ring of box-shadow, not an outline: Blueprint takes the outline from the focused element once the mouse has been used (`.bp3-focus-disabled :focus { outline: none !important }`), and a tab that was just pressed is the focused one
    boxShadow: on ? `0 0 0 2px ${CHROME_TEXT}` : '0 0 0 1px rgba(255,255,255,0.18)',
    fontWeight: on ? 700 : 400,
    opacity: on ? 1 : 0.85,
  })
  return (
    <div data-family-strip="" role="tablist" aria-label="Constructs of the family and the family" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10, padding: '6px 0 8px', borderBottom: '1px solid rgba(255,255,255,0.08)', flex: 'none' }}>
      <div
        role="tab"
        aria-selected={view === 'family'}
        tabIndex={0}
        data-family-tab=""
        title="Oligos of all constructs of the family"
        onClick={onShowFamily}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (isActivationKey(e)) {
            e.preventDefault()
            onShowFamily()
          }
        }}
        style={tab(view === 'family')}
      >
        <FamilyGlyph />
        <span style={familyNext && view !== 'family' ? { fontSize: 12, fontWeight: 700, background: NEXT_STEP_BLUE, color: '#fff', borderRadius: 3, padding: '0 9px', lineHeight: '17px' } : { fontSize: 12 }}>Family</span>
      </div>
      {members.map((m) => {
        const on = view === 'member' && m.id === activeId
        const news = holdsNew(m)
        return (
          <div
            key={m.id}
            role="tab"
            aria-selected={on}
            tabIndex={0}
            data-family-member={m.id}
            title={news.length ? `${m.name}: differs from the construct before in ${news.join(', ')}` : m.name}
            onClick={() => onChoose(m.id)}
            onKeyDown={onKey(m)}
            style={tab(on)}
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
    </div>
  )
}
