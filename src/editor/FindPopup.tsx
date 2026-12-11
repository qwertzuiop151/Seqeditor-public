// FB-29 — a small non-modal find bar that replaces OVE's toolbar magnifier. It floats in
// the top-right of the editor pane (never a full-screen modal — the sequence stays visible
// while searching). Enter / Shift+Enter step through matches, Escape closes. Styling follows
// the app convention (blueprint inputs + dedicated `.find-bar` CSS classes in index.css).
//
// 2026-09-27: wider, and the STRAND is chosen — forward, reverse or both. A hit is a
// REAL selection (findController.goToUnifiedMatch); the field keeps the keyboard while the bar is
// open, and closing it hands the keyboard to the editor so the selection can be typed over.
import { useEffect, useRef, useState } from 'react'
import {
  openFind, closeFind, showMatches, findMatches, goToUnifiedMatch, normalizeQuery, firstMatchFrom, matchIndexAfterEdit, searchOrigin,
  isEditorShortcut, handShortcutToEditor,
  type FindStrand, type UnifiedMatch,
} from './findController'
import { useOveSelector } from '../ove/useOveSelector'
// R61: the chosen strand is pressed, not blue (Find has no required button: typing finds).
import { segmentButtonClass } from '../ui/segmentButton'

const STRANDS: Array<{ id: FindStrand; label: string; title: string }> = [
  { id: 'both', label: 'Both', title: 'Both strands' },
  { id: 'forward', label: 'Fwd', title: 'Forward strand only' },
  { id: 'reverse', label: 'Rev', title: 'Reverse strand only' },
]

export default function FindPopup({
  open,
  onClose,
  editorName,
  resetToken = 0,
}: {
  open: boolean
  onClose: () => void
  editorName: string
  /** Bumped by Ctrl+F while the bar is already open (issue #158): start a new search. */
  resetToken?: number
}) {
  const [query, setQuery] = useState('')
  const [strand, setStrand] = useState<FindStrand>('both')
  const [matches, setMatches] = useState<UnifiedMatch[]>([])
  const [idx, setIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  // Where this search started (issue #164): the caret or selection at the moment the bar opened,
  // NOT the hit the search itself selected, or every typed letter would move the start further on.
  const originRef = useRef(-1)
  const total = matches.length

  // Run a search: build the unified list (sequence hits on the chosen strand(s) + annotations by
  // name or qualifier text), hand its sequence hits to OVE as the highlight, select the first.
  const runSearch = (raw: string, s: FindStrand = strand) => {
    const ms = normalizeQuery(raw) ? findMatches(editorName, raw, { strand: s }) : []
    showMatches(editorName, ms)
    setMatches(ms)
    const first = firstMatchFrom(ms, originRef.current)
    setIdx(first)
    if (ms.length > 0) goToUnifiedMatch(editorName, ms[first])
  }

  // Opening arms OVE's find state and (re)applies the current query; closing clears the
  // highlights. Focus + select the input on open so typing can start at once.
  useEffect(() => {
    if (open) {
      originRef.current = searchOrigin(editorName)
      openFind(editorName)
      if (normalizeQuery(query)) runSearch(query)
      inputRef.current?.focus()
      inputRef.current?.select()
    } else {
      closeFind(editorName)
    }
    // `query` is deliberately NOT a dep: this effect is about OPENING (arm find, focus, seed with
    // whatever is in the box). Re-running it on every keystroke would re-focus and re-select the
    // input mid-typing. Live typing is handled by the input's own onChange.
  }, [open, editorName])

  // THE DOCUMENT CAN CHANGE WHILE THE BAR IS OPEN (it is not modal: bases typed or deleted, undo,
  // redo, a renamed feature). The hits were only made when the query changed, so the counter, the
  // highlights and "next" went on using positions from before the edit: a hit shifted by the typed
  // bases was selected where it used to be (whole-app review 22.11.2026). The list and the highlights
  // are made again from the document as it is now. Nothing is selected: the selection is the edit's.
  const sequence = useOveSelector((root) => root.VectorEditor?.[editorName]?.sequenceData?.sequence ?? '')
  const features = useOveSelector((root) => root.VectorEditor?.[editorName]?.sequenceData?.features)
  const primers = useOveSelector((root) => root.VectorEditor?.[editorName]?.sequenceData?.primers)
  const searched = useRef({ sequence, features, primers })
  useEffect(() => {
    const was = searched.current
    searched.current = { sequence, features, primers }
    const sequenceChanged = was.sequence !== sequence
    if (!open || (!sequenceChanged && was.features === features && was.primers === primers)) return
    if (!normalizeQuery(query)) return
    const ms = findMatches(editorName, query, { strand })
    // Issue #253: when only annotations/primers changed (e.g. creating a primer), sequence search highlights did not move —
    // leaving OVE's search layers untouched avoids any scroll jump. When the sequence itself changed, update highlights without scrolling away.
    if (sequenceChanged) showMatches(editorName, ms, { keepPosition: true })
    setMatches(ms)
    setIdx(matchIndexAfterEdit(ms, searchOrigin(editorName)))
    // `query` and `strand` are not deps: their own handlers search; this effect is about the document.
  }, [sequence, features, primers, open, editorName])

  // Ctrl+F with the bar already open (issue #158): an empty field and no hits, searching again from
  // wherever the selection is now.
  useEffect(() => {
    if (!open || !resetToken) return
    originRef.current = searchOrigin(editorName)
    setQuery('')
    setMatches([])
    setIdx(0)
    showMatches(editorName, [])
    inputRef.current?.focus()
  }, [resetToken])

  if (!open) return null

  // Closing by the user: the bar's own close, then the keyboard goes to the editor, where the
  // selection the search left behind now behaves like any other.
  const close = () => {
    onClose()
    closeFind(editorName, { focusEditor: true })
  }

  const step = (dir: 1 | -1) => {
    if (total <= 0) return
    const n = (idx + dir + total) % total
    setIdx(n)
    goToUnifiedMatch(editorName, matches[n])
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      step(e.shiftKey ? -1 : 1)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (isEditorShortcut(e)) {
      // Ctrl+K and the other editor commands act on the found range (issue #158)
      e.preventDefault()
      handShortcutToEditor(editorName, e.nativeEvent)
    }
  }

  const counter = total > 0 ? `${idx + 1} / ${total}` : query.trim() ? '0 / 0' : ''
  // Name what the active match is: a feature/primer (and, when it was found in a qualifier rather
  // than the name, which one), or a sequence hit and its strand.
  const active = total > 0 ? matches[idx] : undefined
  const activeLabel = !active
    ? ''
    : active.kind === 'annotation'
      ? `${active.annKind}: ${active.label}${active.matchedIn ? ` (in /${active.matchedIn})` : ''}`
      : active.bottomStrand ? 'reverse strand' : 'forward strand'

  return (
    <div className="find-bar bp3-dark" role="search" onMouseDown={(e) => e.stopPropagation()}>
      <input
        ref={inputRef}
        className="bp3-input find-bar__input"
        placeholder="Sequence, feature name or note"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          runSearch(e.target.value)
        }}
        onKeyDown={onKeyDown}
      />
      <div className="bp3-button-group bp3-small find-bar__strand" role="radiogroup" aria-label="Strand">
        {STRANDS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={strand === s.id}
            className={segmentButtonClass(strand === s.id)}
            title={s.title}
            onClick={() => {
              setStrand(s.id)
              runSearch(query, s.id)
              inputRef.current?.focus()
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      <span className="find-bar__count">{counter}</span>
      {activeLabel && (
        <span className="find-bar__count find-bar__active" title={activeLabel}>
          {activeLabel}
        </span>
      )}
      <button
        type="button"
        className="bp3-button bp3-minimal bp3-icon-chevron-up"
        aria-label="Previous match (Shift+Enter)" title="Previous match (Shift+Enter)"
        disabled={total <= 0}
        onClick={() => step(-1)}
      />
      <button
        type="button"
        className="bp3-button bp3-minimal bp3-icon-chevron-down"
        aria-label="Next match (Enter)" title="Next match (Enter)"
        disabled={total <= 0}
        onClick={() => step(1)}
      />
      <button
        type="button"
        className="bp3-button bp3-minimal bp3-icon-cross"
        aria-label="Close (Esc)" title="Close (Esc)"
        onClick={close}
      />
    </div>
  )
}
