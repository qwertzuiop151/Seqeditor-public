// FB-45 — "Add plasmids from the shared folder" search, reused inside the digest comparator's
// selection panel. Deliberately built on the SAME Quick-open machinery as the top-bar QuickOpen
//: pick the folder once (persisted handle), type a name, pick a match — but
// instead of OPENING a window it PARSES the file off-screen and hands the plasmid to onAdd.
import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { folderScanProgressText, readFolderFile, matchFolderFiles, leaf, type QuickOpenFile } from '../../io/quickOpen'
import { folderKey } from '../../io/useFolderSet'
import { useOutsideClose } from '../../workspace/useOutsideClose'
import { FolderScanStatus, ScanNotice } from '../../workspace/FolderBar'
import { useQuickOpenApi } from '../../workspace/QuickOpen'
import { parseSequenceFile } from '../../io/openFile'
import { applyAppearanceScheme } from '../../editor/appearance'
import type { PlasmidInput } from './comparator'
import { fileErrorText } from '../../io/fileErrorText'
import { idOfFile } from '../../search/librarySearch'
import DataLinkButton from '../../ui/DataLinkButton'

export default function FolderPlasmidSearch({ onAdd }: { onAdd: (p: PlasmidInput) => void }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [showList, setShowList] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const [loading, setLoading] = useState<string | null>(null)

  // THE SAME FILE LIST AS QUICK-OPEN, NOT A WALK OF ITS OWN (performance review 04.11.2026). This picker used to
  // walk every folder of the set each time it was shown (literally about 5 seconds before it even
  // loaded), while Quick-open held the same list in memory since the start of the app. Adding a folder here adds
  // it to that one set; a stale list refreshes quietly when the field takes the focus, as Quick-open's does.
  const qo = useQuickOpenApi()
  const files: QuickOpenFile[] = qo?.files ?? []
  const ready = !!qo?.ready
  const folders = qo?.folders ?? []

  useOutsideClose(rootRef, showList, () => setShowList(false))

  const matches = useMemo(() => (ready ? matchFolderFiles(files, query) : []), [ready, files, query])

  if (!qo?.supported) return null

  const multi = folders.length > 1
  const folderName = folders.length === 1 ? folders[0].name : folders.length ? `${folders.length} folders` : null

  const chooseOrGrant = async () => {
    if (folders.length) await qo.grantAndList()
    else await qo.addFolder()
    setShowList(true)
  }

  const changeFolder = async () => {
    await qo.addFolder()
    setShowList(true)
    setQuery('')
  }

  // Parse the picked file OFF-SCREEN and hand the plasmid up — no window opens (design: folder
  // plasmids are loaded for the comparison only).
  const addMatch = async (m: QuickOpenFile) => {
    const h = folders[m.folderIdx]
    if (!h || loading) return
    setLoading(m.rel)
    try {
      const file = await readFolderFile(h, m.rel)
      const seq = await parseSequenceFile(file)
      if (!seq.sequence) throw new Error('The file contains no sequence.')
      applyAppearanceScheme(seq as { features?: unknown; primers?: unknown })
      // #74: always assume circular (plasmids) — linear is never the silent default.
      // which file this is, and the name that tells it from another file called the same (the tooltip of its row, below)
      const folderFile = { id: `${folderKey(h)}:${m.rel}`, pathTitle: multi ? `${m.folderName}/${m.rel}` : m.rel }
      onAdd({ title: leaf(m.rel), sequence: seq.sequence, circular: true, folderFile, sequenceData: seq })
      setQuery('')
      setShowList(false)
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'read'), 'Could not load plasmid')
    } finally {
      setLoading(null)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!showList || matches.length === 0) {
      if (e.key === 'ArrowDown' && ready) setShowList(true)
      return
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((i) => Math.min(i + 1, matches.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); void addMatch(matches[Math.min(highlight, matches.length - 1)]) }
    else if (e.key === 'Escape') setShowList(false)
  }

  const folderTitle = folderName ? `Folder: ${folderName} (click to add another)` : 'Choose the plasmid folder'

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <input
          className="bp3-input bp3-small"
          style={inputStyle}
          placeholder={qo.scanning ? folderScanProgressText(qo.scanning.found) : ready ? 'Add plasmid from folder…' : 'Choose folder →'}
          value={query}
          title={folderTitle}
          onChange={(e) => { setQuery(e.target.value); setHighlight(0); setShowList(true) }}
          onFocus={() => { if (ready) { setShowList(true); qo.refreshIfStale() } }}
          onClick={() => { if (!ready) void chooseOrGrant() }}
          onKeyDown={onKeyDown}
        />
        {/* G1: a folder of the user's comes in here: the one data-link look (it was an unlabelled folder icon). */}
        <DataLinkButton what="folder" size="small" linked={folders.length > 0} title={folderTitle} onClick={() => void changeFolder()} />
        {/* UI prototype c: the folder read is visible here too, where "Add folder…" was pressed. */}
        <FolderScanStatus scanning={qo.scanning} count={null} />
      </div>
      {showList && ready && (
        <div className="app-view-menu bp3-dark" role="listbox" style={dropdownStyle}>
          {/* 1b: same notice, same wording, same way out as Quick-open — one component. */}
          <ScanNotice scan={qo.scan} />
          {matches.map((m, i) => (
            <div
              key={idOfFile(m.folderIdx, m.rel)}
              role="option"
              aria-selected={i === highlight}
              onMouseEnter={() => setHighlight(i)}
              onMouseDown={(e) => { e.preventDefault(); void addMatch(m) }}
              title={multi ? `${m.folderName}/${m.rel}` : m.rel}
              style={{ ...rowStyle, background: i === highlight ? 'rgba(74,144,217,0.35)' : 'transparent', opacity: loading === m.rel ? 0.5 : 1 }}
            >
              {leaf(m.rel)}
              {multi && <span style={folderTagStyle}>{m.folderName}</span>}
            </div>
          ))}
          {query.trim() !== '' && matches.length === 0 && (
            <div style={{ ...rowStyle, opacity: 0.6, cursor: 'default' }}>No file in the folder matches “{query}”.</div>
          )}
        </div>
      )}
    </div>
  )
}

const inputStyle: CSSProperties = { width: 220, fontSize: 13 }
const dropdownStyle: CSSProperties = { position: 'absolute', top: '100%', left: 0, marginTop: 2, minWidth: 240, maxHeight: 280, overflowY: 'auto', zIndex: 100000 }
const rowStyle: CSSProperties = { padding: '4px 10px', cursor: 'pointer', fontSize: 13, whiteSpace: 'nowrap', borderRadius: 3, display: 'flex', justifyContent: 'space-between', gap: 12 }
const folderTagStyle: CSSProperties = { opacity: 0.5, fontSize: 11 }
