// WHICH PLASMIDS a digest window works on — the shared picker.
//
// Built for the comparator (FB-45) and given a second consumer by issue #100: the manual digest
// used to be one window per construct, so cutting four plasmids with the same enzyme meant four
// windows and four times the picking. Both windows now answer "which plasmids?" the same way —
// tick the open ones, search the shared folder for ones that are not open — and differ only in
// what they do with the set.
//
// The selection STATE is `usePlasmidSelection`; this file is the UI over it. They are separate
// because the comparator holds a second, snapshotted set (what it last compared) alongside the
// live one, and only the live one belongs here.
import { useMemo, useState, type CSSProperties } from 'react'
import { plasmidKey, resolvePickedPlasmids, withFolderPick, type PlasmidInput } from './comparator'
import FolderPlasmidSearch from './FolderPlasmidSearch'

export interface PlasmidSelection {
  /** Keys (not titles — see PlasmidInput.key) ticked in the "open plasmids" column. */
  checked: ReadonlySet<string>
  toggle: (key: string) => void
  /** Plasmids loaded from a folder — not open in any window. */
  added: PlasmidInput[]
  addPlasmid: (p: PlasmidInput) => void
  removeAdded: (title: string) => void
  /** The resolved set, in candidate order then added order, de-duplicated by title. */
  selection: PlasmidInput[]
}

/**
 * Plasmids are picked by KEY, not by the name on the row: an open construct is identified by its
 * window, a folder-loaded one by its file name. Keying on the shown title looked equivalent and was
 * not — two windows really can both be called "Untitled sequence", and the second of them was then
 * dropped as a duplicate of the first and could not be selected at all (measured on the live app,
 * issue #100).
 */
export function usePlasmidSelection(candidates: PlasmidInput[], initialKeys: string[] = []): PlasmidSelection {
  const [checked, setChecked] = useState<Set<string>>(() => new Set(initialKeys))
  const [added, setAdded] = useState<PlasmidInput[]>([])

  const toggle = (key: string) =>
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  // A plasmid picked from the folder that is ALREADY here — under its own key or under the name of
  // an open window, which is that window's file name — is not added a second time. Same rule as
  // resolvePickedPlasmids, or the chip would appear and then quietly not reach the gel.
  // The file of an open window is SELECTED, through that window's tick: dropping the pick because a
  // window of the name existed, ticked or not, left the pick without any result (whole-app review
  // packet 3, digest-08).
  const addPlasmid = (p: PlasmidInput) => {
    const open = candidates.filter((c) => plasmidKey(c) === plasmidKey(p) || c.title === p.title)
    if (open.length) {
      setChecked((prev) => (open.some((c) => prev.has(plasmidKey(c))) ? prev : new Set([...prev, plasmidKey(open[0])])))
      return
    }
    // the same file again changes nothing; another file of the same name is listed under its path (comparator.withFolderPick)
    setAdded((prev) => {
      const next = withFolderPick(prev, p)
      return next.length === prev.length && next.every((x, i) => x === prev[i]) ? prev : next
    })
  }
  const removeAdded = (key: string) => setAdded((prev) => prev.filter((p) => plasmidKey(p) !== key))

  const selection = useMemo(() => resolvePickedPlasmids(candidates, checked, added), [candidates, checked, added])
  return { checked, toggle, added, addPlasmid, removeAdded, selection }
}

/** The picking panel itself: the open windows as a checklist, plus a search over the shared
 *  construct folders for plasmids that are not open. `children` is where the consumer puts its
 *  own action (the comparator's "Compare" button; the manual digest has none — it is live). */
export default function PlasmidPicker({
  candidates,
  sel,
  children,
}: {
  candidates: PlasmidInput[]
  sel: PlasmidSelection
  children?: React.ReactNode
}) {
  return (
    <div style={pickPanel}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 200 }}>
          <div style={pickLabel}>Open plasmids</div>
          {candidates.length === 0 ? (
            <div style={{ opacity: 0.5, fontSize: 12 }}>No constructs open.</div>
          ) : (
            candidates.map((c) => (
              <label key={plasmidKey(c)} style={checkRow}>
                <input type="checkbox" checked={sel.checked.has(plasmidKey(c))} onChange={() => sel.toggle(plasmidKey(c))} />
                <span style={{ whiteSpace: 'nowrap' }}>{c.title}</span>
              </label>
            ))
          )}
        </div>
        <div style={{ minWidth: 220 }}>
          <div style={pickLabel}>Add from folder</div>
          <FolderPlasmidSearch onAdd={sel.addPlasmid} />
          {sel.added.length > 0 && (
            <div style={{ marginTop: 6 }}>
              {sel.added.map((p) => (
                <div key={plasmidKey(p)} style={addedRow}>
                  <span style={{ whiteSpace: 'nowrap' }}>{p.title}</span>
                  <button
                    type="button"
                    className="bp3-button bp3-minimal bp3-small bp3-icon-cross"
                    aria-label={`Remove ${p.title}`}
                    title="Remove"
                    onClick={() => sel.removeAdded(plasmidKey(p))}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {children}
    </div>
  )
}

const pickPanel: CSSProperties = { padding: '10px 12px', borderBottom: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }
const pickLabel: CSSProperties = { fontSize: 12, fontWeight: 600, opacity: 0.7, marginBottom: 4 }
const checkRow: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', cursor: 'pointer', fontSize: 13 }
const addedRow: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 13, padding: '1px 0' }
