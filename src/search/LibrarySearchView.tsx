// issue #46 — the Library-search window. Pick the folders you keep constructs in (the same persisted
// folder list Quick-open uses — a project rule, one machinery), then search their CONTENT:
// features, a DNA motif (both strands), or a peptide motif in the 6-frame translation.
//
// Files are read + parsed ONCE into an in-memory index; after that every query is instant. The
// search is LIVE: no search button, results update as you type (and while the index is still
// filling, so a big folder shows hits immediately instead of making you wait for the last file).
// Files that fail to parse are counted and reported honestly rather than silently skipped.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useDragGesture } from '../util/useDragGesture'
import { useDebouncedValue } from '../util/useDebouncedValue'
import { keyActivate } from '../util/keyActivate'
import { readFolderFile } from '../io/quickOpen'
import { useLibraryIndex } from './useLibraryIndex'
import AddHitMenu from './AddHitMenu'
import { FolderChips, FolderScanStatus, ScanNotice } from '../workspace/FolderBar'
import ChooseFolderButton from '../workspace/ChooseFolderButton'
import { NextFieldGo, nextFieldClass } from '../ui/nextStepField'
// R61: the chosen search mode is pressed, not blue; the one blue is the next step (Add plasmid folder… while there is none).
import { segmentButtonClass } from '../ui/segmentButton'
import {
  searchLibrary,
  warmProteinFrames,
  collectFeatureTypes,
  flattenHits,
  groupHits,
  hitLength,
  matchedBases,
  isRunnableQuery,
  isCombinedFeatureQuery,
  COMBINED_FEATURE_EXAMPLE,
  queryLengthOf,
  MIN_QUERY_LEN,
  isNucleotideQuery,
  nonNucleotideChars,
  parseLengthBound,
  lengthFieldProps,
  effectiveFeatureType,
  idOfFile,
  type SearchMode,
  type SearchQuery,
  type FileHits,
  type FlatHit,
} from './librarySearch'
import { formatNumber } from '../util/formatNumber'
import { fileErrorText } from '../io/fileErrorText'

export interface LibrarySearchPayload {
  /** Nothing to seed today — the window owns its own state. Kept so the payload can grow. */
  seedQuery?: string
}

/** "just now" / "5 min ago" / "3 h ago" / "2 days ago" — a light freshness hint for the cache. */
function agoLabel(savedAt: number, now: number): string {
  const s = Math.max(0, Math.round((now - savedAt) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

const MODES: { id: SearchMode; label: string; hint: string }[] = [
  { id: 'feature', label: 'Features', hint: `Feature name or description, e.g. "terminator" or "${COMBINED_FEATURE_EXAMPLE}"` },
  { id: 'sequence', label: 'Sequence / oligo', hint: 'DNA motif or oligo sequence; both strands, IUPAC codes' },
  { id: 'protein', label: 'Protein motif', hint: 'Amino acid motif, e.g. "HHHHHH"; six frames, X = any residue' },
]

export default function LibrarySearchView({
  onOpenFile,
}: {
  onOpenFile: (file: File, opts?: { select?: { start: number; end: number }; sourceKey?: string }) => void
}) {
  // Folders + the index built from them: one shared hook (also used by the Golden Gate window).
  const { folderSet, index, scanning, walking, scan, rescan } = useLibraryIndex()
  const startDrag = useDragGesture()

  const [mode, setMode] = useState<SearchMode>('feature')
  const [text, setText] = useState('')
  const queryRef = useRef<HTMLInputElement>(null)
  // Typing must stay responsive on a big library: the input updates instantly, the SEARCH runs on
  // a slightly debounced copy of the text.
  const [debouncedText] = useDebouncedValue(text, 120)
  const [featureType, setFeatureType] = useState('')
  const [minLength, setMinLength] = useState('')
  const [maxLength, setMaxLength] = useState('')
  // Which multi-file groups are expanded to show their individual files (by group key).
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // Column widths (px), draggable from the header. Keyed by column key, shared across modes.
  const [colW, setColW] = useState<Record<string, number>>(defaultColWidths)
  // Sort: click a header to sort by that characteristic; click again to reverse. null = default
  // order (by name, then file — the reading order groupHits already produces).
  const [sort, setSort] = useState<{ key: ColKey; dir: 1 | -1 } | null>(null)

  const folders = folderSet.folders
  const supported = folderSet.supported
  const addFolder = () => void folderSet.addFolder()
  const removeFolder = (i: number) => void folderSet.removeFolder(i)

  const featureTypes = useMemo(() => (index ? collectFeatureTypes(index.records) : []), [index])
  // The type the query filters by is the one the select can show (librarySearch.effectiveFeatureType): a type no longer in the index
  // is not applied while the select shows 'all types'. The choice itself is kept and applies again once the index holds the type.
  const shownFeatureType = effectiveFeatureType(featureType, featureTypes)

  const query: SearchQuery = useMemo(
    () => ({
      mode,
      text: debouncedText,
      featureType: mode === 'feature' ? shownFeatureType : undefined,
      // grouped digits ('5,000', the way the app shows lengths) are read as one number (librarySearch.parseLengthBound)
      minLength: parseLengthBound(minLength),
      maxLength: parseLengthBound(maxLength),
    }),
    [mode, debouncedText, shownFeatureType, minLength, maxLength],
  )

  // LIVE results: derived from the index + the query, so they update as you type, as you switch
  // mode, and as the index grows during scanning. No search button, no stale result list.
  // Protein mode: translate the library's six frames in the background as soon as the mode is
  // chosen, so the first keystrokes do not pay for it (warmProteinFrames, measured 2026-09-27).
  useEffect(() => {
    if (mode !== 'protein' || !index) return
    return warmProteinFrames(index.records)
  }, [mode, index])

  const results = useMemo<(FileHits[] & { truncated?: boolean }) | null>(() => {
    if (!index || !isRunnableQuery(query)) return null
    return searchLibrary(index.records, query)
  }, [index, query])

  /**
   * Open the construct a hit lives in AND land on the hit: the found range is pre-selected and
   * scrolled to, so you arrive at the element you searched for instead of at base 1.
   * Hits are 1-based inclusive; OVE's selectionLayer is 0-based inclusive.
   */
  const openHit = async (hit: FlatHit) => {
    const rec = hit.record
    const folder = folders[rec.folderIdx]
    if (!folder) return
    try {
      const file = await readFolderFile(folder, rec.rel)
      // An origin-spanning hit (end < start on a circular molecule) can't be one linear range —
      // select from its start to the end of the molecule so the view still lands on the find.
      const start = hit.start - 1
      const end = hit.end >= hit.start ? hit.end - 1 : Math.max(start, rec.length - 1)
      onOpenFile(file, { select: { start, end }, sourceKey: idOfFile(rec.folderIdx, rec.rel) })
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'read'), 'Could not open file')
    }
  }

  const toggleGroup = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  // Column resize: drag a header edge. Uses the shared gesture (util/dragGesture) like every
  // other drag in the app, so the listeners are also released if this window closes mid-drag —
  // which additionally guarantees the userSelect override cannot get stuck on <body>.
  const startResize = (e: React.MouseEvent, col: Col) => {
    e.stopPropagation()
    const key = col.key
    const startW = colW[key] ?? col.defaultW
    document.body.style.userSelect = 'none' // no text selection while dragging
    startDrag(e, {
      onMove: (dx) => setColW((prev) => ({ ...prev, [key]: Math.max(col.min, startW + dx) })),
      onEnd: () => {
        document.body.style.userSelect = ''
      },
    })
  }

  // The rows the user actually sees: one per FOUND THING, file demoted to a column.
  // Identical finds across files (same name+type+bases) collapse into ONE group so the same
  // "Ubiquitin 10 promoter" isn't listed ten times (user 2026-07-23); expandable to every file.
  const combined = mode === 'feature' && isCombinedFeatureQuery(query.text)
  const flat = useMemo(() => (results ? flattenHits(results, { byFile: combined }) : []), [results, combined])
  const groups = useMemo(() => groupHits(flat, { ungrouped: combined }), [flat, combined])
  // Per-group characteristics that answer "why weren't these same-named features grouped?" — the
  // length (bp) is the usual differentiator; when same-named groups also share a length, a short
  // 5' base fingerprint makes the sequence difference visible. Computed once per result set.
  const describe = useMemo(() => {
    // How many distinct groups share each label, and whether a length is unique within that label.
    const byLabel = new Map<string, number[]>()
    for (const g of groups) {
      const len = hitLength(g.representative, g.representative.record.length)
      const arr = byLabel.get(g.representative.label) ?? []
      arr.push(len)
      byLabel.set(g.representative.label, arr)
    }
    return (g: (typeof groups)[number]) => {
      const h = g.representative
      const len = hitLength(h, h.record.length)
      const lens = byLabel.get(h.label) ?? [len]
      const hasSiblings = lens.length > 1 // another group shares this name
      const lengthIsAmbiguous = lens.filter((l) => l === len).length > 1 // …and shares this length
      const bases = matchedBases(h, h.record.sequence)
      const fingerprint = lengthIsAmbiguous ? bases.slice(0, 8) : ''
      return { len, hasSiblings, fingerprint }
    }
  }, [groups])
  // Groups in display order: the default (from groupHits) unless a column sort is active. Sorting
  // by a characteristic answers "show me the shortest / all the CDS together / …".
  const sortedGroups = useMemo(() => {
    if (!sort) return groups
    const val = (g: (typeof groups)[number]): number | string => {
      const h = g.representative
      switch (sort.key) {
        case 'length': return hitLength(h, h.record.length)
        case 'position': return h.start
        case 'type':
        case 'frame': return (h.detail ?? '').toLowerCase()
        case 'strand': return h.forward ? 0 : 1
        case 'file': return g.count > 1 ? `￿${g.count}` : h.record.displayName.toLowerCase() // groups after single files
        case 'name': default: return h.label.toLowerCase()
      }
    }
    return [...groups].sort((a, b) => {
      const va = val(a), vb = val(b)
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { sensitivity: 'base' })
      return c !== 0 ? c * sort.dir : a.representative.label.localeCompare(b.representative.label, undefined, { sensitivity: 'base' })
    })
  }, [groups, sort])

  // A header click sorts by that column; clicking the SAME column just flips direction (no third
  // "off" state — you get the default order back by sorting on Name, user 2026-07-23).
  const toggleSort = (key: ColKey) =>
    setSort((prev) => (prev?.key === key ? { key, dir: prev.dir === 1 ? -1 : 1 } : { key, dir: 1 }))

  // A non-empty but too-short sequence/protein query: explain the minimum instead of silently
  // showing nothing (and it's what prevents the freeze from a 1-base query).
  const tooShort = mode !== 'feature' && text.trim() !== '' && queryLengthOf(query) < MIN_QUERY_LEN[mode]
  // Soft hint only — never an auto-switch: H/D/V/B are valid IUPAC codes, so a peptide motif can
  // also read as legal DNA. Only flag characters that are no nucleotide code at all.
  const dnaWarning = mode === 'sequence' && text.trim() !== '' && !isNucleotideQuery(text)

  // Placed AFTER every hook on purpose — an early return above them would make the hook order
  // conditional (rules of hooks), even though `supported` never changes during the lifetime.
  if (!supported) return <div style={emptyStyle}>This build does not support folder selection.</div>

  return (
    <div style={wrapStyle}>
      {/* ONE row for the search: what is searched, the query, the type and the length (20.11.2026, approving the header proposals: these were four
          rows of their own); the folders and the status in the row below it. */}
      <div style={rowStyle}>
        <span style={inlineLabel}>Search in</span>
        <div className="bp3-button-group bp3-small" data-tour="library-mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={segmentButtonClass(mode === m.id)}
              title={m.hint}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span style={{ ...inlineLabel, marginLeft: 10 }}>Query</span>
        {/* A search field that looks like one (module review 2026-10-11): framed by the app-wide
            field rule in index.css, with the search glyph. */}
        {/* UI prototype 5: once a folder is chosen and nothing is typed, the query is THE input field that is the next step
            (src/ui/nextStepField.tsx); the search runs as one types, so the attached "Search" puts the caret in the field. */}
        <div className={`bp3-input-group bp3-small ${nextFieldClass(folders.length > 0 && text === '')}`} data-tour="library-query" style={{ flex: 1, minWidth: 160 }}>
          <span className="bp3-icon bp3-icon-search app-next-field__glyph" />
          <input
            ref={queryRef}
            className="bp3-input bp3-small app-next-field__input"
            style={{ width: '100%' }}
            placeholder={MODES.find((m) => m.id === mode)!.hint}
            value={text}
            autoFocus={folders.length > 0}
            onChange={(e) => setText(e.target.value)}
          />
          <NextFieldGo label="Search" isNext={folders.length > 0 && text === ''} title="Results update with each keystroke" onClick={() => queryRef.current?.focus()} />
        </div>
        {text && (
          <button type="button" className="bp3-button bp3-minimal bp3-small" title="Clear query" onClick={() => setText('')}>
            ×
          </button>
        )}
        {mode === 'feature' && (
          <select className="bp3-input bp3-small" style={{ width: 150 }} value={shownFeatureType} onChange={(e) => setFeatureType(e.target.value)} title="Restrict to one feature type">
            <option value="">all types</option>
            {featureTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        )}
        <span style={{ ...inlineLabel, marginLeft: 10 }}>Length (bp)</span>
        {/* A bound that is not a number is not applied; the field says so (red, with the reason as tooltip) instead of silently
            searching without it (whole-app review; accepted 23.11.2026). */}
        <input {...lengthFieldProps(minLength)} style={{ width: 90 }} placeholder="min" value={minLength} onChange={(e) => setMinLength(e.target.value)} />
        <span style={{ opacity: 0.5 }}>-</span>
        <input {...lengthFieldProps(maxLength)} style={{ width: 90 }} placeholder="max" value={maxLength} onChange={(e) => setMaxLength(e.target.value)} />
      </div>
      <div style={rowStyle}>
        <span style={inlineLabel}>Folders</span>
        <FolderChips
          folders={folders}
          onRemove={removeFolder}
          onAdd={addFolder}
          dataTour="library-folders"
          style={{ padding: 0, borderBottom: 'none' }}
        >
          {folders.length > 0 && (
            <button type="button" className="bp3-button bp3-minimal bp3-small" style={{ fontSize: 11 }} disabled={!!scanning} title="Re-read all folders" onClick={() => void rescan()}>
              ⟳ Rescan
            </button>
          )}
          {/* UI prototype c: listing and reading the folder are visible where "Add folder…" was pressed, not only as a number at the far right. */}
          <FolderScanStatus scanning={walking} count={null} reading={scanning} />
        </FolderChips>
        {/* status: always says what the result list currently reflects */}
        <span style={{ ...statusStyle, marginLeft: 'auto', borderTop: 'none', paddingTop: 0 }}>
        {folders.length === 0 ? (
          <>No folder selected.</>
        ) : (
          <>
            {scanning ? (
              <span style={{ color: '#7FB2E5' }}>
                Reading files … {scanning.done}/{scanning.total}
              </span>
            ) : (
              <>
                {index?.records.length ?? 0} files indexed
                {index?.savedAt != null && <span style={{ opacity: 0.7 }}> · scanned {agoLabel(index.savedAt, Date.now())}</span>}
              </>
            )}
            {!!index?.failed.length && <span style={{ color: '#E4A15C' }}> · {index.failed.length} unreadable</span>}
            {results ? (
              <>
                {' · '}
                {flat.length === 0
                  ? 'no match'
                  : `${groups.length} ${UNIT[mode]}${groups.length !== flat.length ? ` (${flat.length} in ${results.length} file(s))` : ` in ${results.length} file(s)`}`}
                {results.truncated && <span style={{ color: '#E4A15C' }}> · showing the first {flat.length}</span>}
              </>
            ) : (
              !scanning && (
                tooShort && <> · at least {MIN_QUERY_LEN[mode]} {mode === 'protein' ? 'residues' : 'characters'}</>
              )
            )}
          </>
        )}
      </span>
      </div>
      {/* 1b: the walk that fed this index was cut short — say so, and offer the full scan. */}
      <ScanNotice scan={scan} />

      {mode === 'sequence' && dnaWarning && (
        <div style={{ ...noteStyle, color: '#E4A15C' }}>
          {/* Name the offending characters. This used to echo the whole cleaned query, which for a
              pasted 600-base sequence said nothing at all and filled the panel. */}
          Not an IUPAC nucleotide code: {nonNucleotideChars(text).map((c) => `“${c}”`).join(', ')}
        </div>
      )}


      {/* RESULTS — a real table: one row per FOUND THING (never per file, a project rule), each
          characteristic in its OWN resizable column under a sticky header (user 2026-07-23). The
          LEFT chevron expands a multi-file group; strand is a horizontal →/← chip, never a caret. */}
      {/* UI prototype F5/D2: with no folder there is nothing to search, so the place of the results holds the one next step,
          the same button as on the start screen; the query field no longer takes the caret in this state. */}
      {folders.length === 0 ? (
        <div style={noFolderStyle}>
          <ChooseFolderButton large onChoose={addFolder} />
        </div>
      ) : (() => {
        const cols = COLUMNS[mode]
        // the last column holds the "Add to" button of the row (it is no characteristic: it is not sorted and not resized)
        const template = `${GUTTER_W}px ` + cols.map((c) => `${colW[c.key] ?? c.defaultW}px`).join(' ') + ` ${ADD_W}px`
        const totalW = GUTTER_W + cols.reduce((s, c) => s + (colW[c.key] ?? c.defaultW), 0) + ADD_W

        // Render one characteristic cell for a hit. Same order as the header ⇒ columns stay aligned.
        const cell = (col: Col, h: FlatHit, d: ReturnType<typeof describe>, g: (typeof groups)[number], open: boolean) => {
          const alignStyle: CSSProperties = { textAlign: col.align ?? 'left', justifyContent: col.align === 'right' ? 'flex-end' : col.align === 'center' ? 'center' : 'flex-start' }
          switch (col.key) {
            case 'name':
              return <span style={{ ...cellBase, ...nameCell, fontFamily: mode === 'feature' ? undefined : 'ui-monospace, monospace' }} title={h.label}>{h.label}</span>
            case 'type':
              return <span style={{ ...cellBase, ...metaCell }} title={h.detail}>{h.detail ?? '-'}</span>
            case 'frame':
              return <span style={{ ...cellBase, ...metaCell }} title={h.detail}>{h.detail ?? '-'}</span>
            case 'length':
              return (
                <span style={{ ...cellBase, ...numCell, ...alignStyle }} title={d.fingerprint ? `${d.len} bp · 5′ ${d.fingerprint}…` : `${d.len} bp`}>
                  {formatNumber(d.len)} bp{d.fingerprint ? <span style={{ opacity: 0.5 }}> ·{d.fingerprint.slice(0, 4)}…</span> : null}
                </span>
              )
            case 'strand':
              return (
                <span style={{ ...cellBase, ...alignStyle }}>
                  <span style={{ ...strandChip, color: h.forward ? STRAND_FWD : STRAND_REV, background: h.forward ? STRAND_FWD_BG : STRAND_REV_BG }} title={h.forward ? 'forward strand' : 'reverse strand'}>
                    {h.forward ? '→' : '←'}
                  </span>
                </span>
              )
            case 'position':
              return (
                <span style={{ ...cellBase, ...numCell, ...alignStyle }}>
                  {formatNumber(h.start)}<span style={{ opacity: 0.5 }}>-</span>{formatNumber(h.end)}
                  {/* A group holds several positions; the row shows the first, so say there are more. */}
                  {/* "+1" read as arithmetic ("801 plus 1") — it is a count of further sites (audit 10.10.). */}
                  {g.count > 1 && <span style={{ opacity: 0.6 }}> +{g.count - 1} more</span>}
                </span>
              )
            case 'file':
              return g.count > 1 ? (
                <span style={{ ...cellBase, ...alignStyle }}>
                  <span
                    style={countPill}
                    role="button"
                    tabIndex={0}
                    aria-expanded={open}
                    onClick={(e) => { e.stopPropagation(); toggleGroup(g.key) }}
                    onKeyDown={keyActivate(() => toggleGroup(g.key), { stopPropagation: true })}
                    title={open ? 'Hide matches' : `Show all ${g.count} matches`}
                  >
                    {groupCountLabel(g)}
                  </span>
                </span>
              ) : (
                <span style={{ ...cellBase, ...fileCell, ...alignStyle }} title={`${h.record.folderName}/${h.record.rel} · ${formatNumber(h.record.length)} bp · ${h.record.circular ? 'circular' : 'linear'}`}>{h.record.displayName}</span>
              )
          }
        }

        return (
          <div style={tableScrollStyle}>
            <div style={{ minWidth: totalW }}>
              {/* Sticky header: click a label to sort by that characteristic (again = reverse,
                  again = off); drag the right edge to resize the column. */}
              <div data-tour="library-results" style={{ ...headerRowStyle, gridTemplateColumns: template }}>
                <span />
                {cols.map((c) => (
                  // A column header that sorts is a control, so it answers the keyboard and reports
                  // its sort state. It stays a <span> rather than becoming a <button> because the
                  // resize handle is a child and a nested interactive element inside a button is
                  // invalid; role + tabIndex + Enter/Space give the same behaviour without that.
                  <span
                    key={c.key}
                    role="button"
                    tabIndex={0}
                    aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                    style={{ ...headerCellStyle, justifyContent: c.align === 'right' ? 'flex-end' : c.align === 'center' ? 'center' : 'flex-start', cursor: 'pointer', color: sort?.key === c.key ? ACCENT : undefined }}
                    onClick={() => toggleSort(c.key)}
                    onKeyDown={keyActivate(() => toggleSort(c.key))}
                    title={`Sort by ${c.label.toLowerCase()}`}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.label}</span>
                    <span style={{ width: 10, flex: '0 0 auto', fontSize: 9 }}>{sort?.key === c.key ? (sort.dir === 1 ? '▲' : '▼') : ''}</span>
                    <span style={resizeHandleStyle} onMouseDown={(e) => startResize(e, c)} title="Drag to resize" />
                  </span>
                ))}
                <span />
              </div>

              {sortedGroups.slice(0, RENDER_CAP).map((g) => {
                const h = g.representative
                const multi = g.count > 1
                const open = expanded.has(g.key)
                const d = describe(g)
                return (
                  <div key={g.key} style={groupBlockStyle}>
                    <div
                      className="app-hit-row"
                      style={{ ...hitRowStyle, gridTemplateColumns: template }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void openHit(h) } }}
                      onClick={() => void openHit(h)}
                      onMouseEnter={(e) => (e.currentTarget.style.background = ROW_HOVER)}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                      title={multi ? `Open ${h.record.displayName} (first of ${g.count} matches)` : 'Open and select'}
                    >
                      {/* Big, obvious expand chevron (groups only); own click, doesn't open. */}
                      <span
                        style={{ ...gutterStyle, cursor: multi ? 'pointer' : 'default' }}
                        role={multi ? 'button' : undefined}
                        tabIndex={multi ? 0 : undefined}
                        aria-expanded={multi ? open : undefined}
                        aria-label={multi ? (open ? 'Collapse matches' : 'Expand matches') : undefined}
                        onKeyDown={multi ? keyActivate(() => toggleGroup(g.key), { stopPropagation: true }) : undefined}
                        onClick={multi ? (e) => { e.stopPropagation(); toggleGroup(g.key) } : undefined}
                        onMouseEnter={multi ? (e) => (e.currentTarget.style.background = 'rgba(127,178,229,0.2)') : undefined}
                        onMouseLeave={multi ? (e) => (e.currentTarget.style.background = 'transparent') : undefined}
                        title={multi ? (open ? 'Hide matches' : `Show all ${g.count} matches`) : undefined}
                      >
                        {multi ? <span style={{ ...chevronStyle, transform: open ? 'rotate(90deg)' : 'none' }}>▸</span> : null}
                      </span>
                      {cols.map((c) => <span key={c.key}>{cell(c, h, d, g, open)}</span>)}
                      <span style={addCell}><AddHitMenu hit={h} mode={mode} folders={folders} matches={g.count} /></span>
                    </div>

                    {/* Expanded members: one file per indented row, aligned under the name column. */}
                    {multi && open && (
                      <div style={memberListStyle}>
                        {g.members.map((m, i) => (
                          <div
                            key={`${idOfFile(m.record.folderIdx, m.record.rel)}:${i}`}
                            role="button"
                            tabIndex={0}
                            className="app-hit-row"
                            style={{ ...memberRowStyle, maxWidth: totalW }}
                            onClick={() => void openHit(m)}
                            onKeyDown={keyActivate(() => void openHit(m))}
                            onMouseEnter={(e) => (e.currentTarget.style.background = ROW_HOVER)}
                            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                            title={`${m.record.folderName}/${m.record.rel} · ${formatNumber(m.record.length)} bp · ${m.record.circular ? 'circular' : 'linear'} · click to open and select this match`}
                          >
                            <span style={memberFileStyle}>{m.record.displayName}</span>
                            <span style={{ ...numCell, opacity: 0.6, flex: '0 0 auto' }}>
                              {formatNumber(m.start)}<span style={{ opacity: 0.5 }}>-</span>{formatNumber(m.end)}
                            </span>
                            <AddHitMenu hit={m} mode={mode} folders={folders} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
              {groups.length > RENDER_CAP && <div style={overflowNoteStyle}>… and {groups.length - RENDER_CAP} more</div>}
              {results && groups.length === 0 && !scanning && <div style={emptyStyle}>No match in {index?.records.length ?? 0} files.</div>}
            </div>
          </div>
        )
      })()}
    </div>
  )
}

/** How many rows are actually rendered — a guard against a query matching tens of thousands. */
const RENDER_CAP = 500

/** The result list is labelled by WHAT was searched for, so the status line matches the query. */
const UNIT: Record<SearchMode, string> = { feature: 'features', sequence: 'sequence matches', protein: 'motif matches' }

// --- table columns (per search mode) --------------------------------------------------------
// Each characteristic is its OWN aligned column with a short sticky header (user 2026-07-23), and
// every column is resizable by dragging its header edge. The chevron gutter is a fixed lead column.
type ColKey = 'name' | 'type' | 'length' | 'frame' | 'strand' | 'position' | 'file'
interface Col {
  key: ColKey
  label: string
  align?: 'left' | 'right' | 'center'
  defaultW: number
  min: number
}
const GUTTER_W = 28
/** The width of the last column, the one with the "Add to" button of each row. */
const ADD_W = 100
// the button stands at the right end of the table's columns; the rows of an expanded group end at the same place (memberRowStyle in the member list), so that the buttons stand in one line
const addCell: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '2px 8px' }
const COLUMNS: Record<SearchMode, Col[]> = {
  feature: [
    { key: 'name', label: 'Feature', defaultW: 190, min: 90 },
    { key: 'type', label: 'Type', defaultW: 110, min: 56 },
    { key: 'length', label: 'Length', align: 'right', defaultW: 84, min: 56 },
    { key: 'strand', label: 'Strand', align: 'center', defaultW: 76, min: 60 },
    { key: 'position', label: 'Position', align: 'right', defaultW: 116, min: 80 },
    { key: 'file', label: 'File', align: 'right', defaultW: 150, min: 90 },
  ],
  protein: [
    { key: 'name', label: 'Motif', defaultW: 160, min: 90 },
    { key: 'frame', label: 'Reading frame', defaultW: 150, min: 80 },
    { key: 'strand', label: 'Strand', align: 'center', defaultW: 76, min: 60 },
    { key: 'position', label: 'Position', align: 'right', defaultW: 116, min: 80 },
    { key: 'file', label: 'File', align: 'right', defaultW: 150, min: 90 },
  ],
  sequence: [
    { key: 'name', label: 'Sequence', defaultW: 230, min: 120 },
    { key: 'strand', label: 'Strand', align: 'center', defaultW: 76, min: 60 },
    { key: 'position', label: 'Position', align: 'right', defaultW: 116, min: 80 },
    { key: 'file', label: 'File', align: 'right', defaultW: 150, min: 90 },
  ],
}
/** Default width per column key, merged across modes (same key → same default). */
function defaultColWidths(): Record<string, number> {
  const w: Record<string, number> = {}
  for (const cols of Object.values(COLUMNS)) for (const c of cols) w[c.key] = c.defaultW
  return w
}

// --- palette ---
// Strand green/red, but LIGHTER than the maps' APPEARANCE_PALETTE (#47B972 / #E4574C): these are
// text and thin swatches on the dark result rows, where the map fills are too dark to read. Same
// hue family on purpose, deliberately NOT the same values — do not "unify" them with the palette
// without checking the contrast on a result row first. (The comment here used to claim they
// matched the maps, which they never did.)
const STRAND_FWD = '#5FCF8E'
const STRAND_REV = '#EC6A5E'
const STRAND_FWD_BG = 'rgba(95,207,142,0.14)'
const STRAND_REV_BG = 'rgba(236,106,94,0.14)'
const ACCENT = '#7FB2E5'
const ROW_HOVER = 'rgba(127,178,229,0.13)'

const wrapStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, padding: 10, height: '100%', boxSizing: 'border-box', fontSize: 13 }
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }
// a label beside its control inside a row of several controls
const inlineLabel: CSSProperties = { flex: '0 0 auto', opacity: 0.7, fontSize: 12 }
const statusStyle: CSSProperties = { fontSize: 11, opacity: 0.75, borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: 6 }
const noteStyle: CSSProperties = { fontSize: 11, paddingLeft: 86 }
// The scroll container holds BOTH the sticky header and the rows, so horizontal resize-overflow
// scrolls them together while the header stays pinned vertically.
const tableScrollStyle: CSSProperties = { flex: 1, overflow: 'auto', minHeight: 0 }

// Sticky header: short column labels + a drag handle per column (position:sticky pins it top).
const headerRowStyle: CSSProperties = { display: 'grid', alignItems: 'stretch', position: 'sticky', top: 0, zIndex: 2, background: '#222c34', borderBottom: '1px solid rgba(255,255,255,0.15)', fontSize: 11, fontWeight: 600, letterSpacing: 0.2, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase' }
const headerCellStyle: CSSProperties = { position: 'relative', display: 'flex', alignItems: 'center', padding: '5px 8px', overflow: 'hidden', whiteSpace: 'nowrap' }
// A thin invisible strip on the column's right edge; hover shows a blue bar. Drag to resize.
const resizeHandleStyle: CSSProperties = { position: 'absolute', top: 0, right: -3, width: 7, height: '100%', cursor: 'col-resize', borderRight: '2px solid transparent' }

// One result = one FOUND THING; the file is the quiet trailing cell.
const groupBlockStyle: CSSProperties = { borderBottom: '1px solid rgba(255,255,255,0.05)' }
const hitRowStyle: CSSProperties = { display: 'grid', alignItems: 'center', cursor: 'pointer', transition: 'background 90ms' }
// Every grid cell shares this base; per-column style layers on top.
const cellBase: CSSProperties = { display: 'flex', alignItems: 'center', padding: '5px 8px', overflow: 'hidden', whiteSpace: 'nowrap', fontSize: 12 }
// Left gutter: a big, obvious expand chevron for groups, empty (aligned) for lone hits.
const gutterStyle: CSSProperties = { display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', borderRadius: 4 }
const chevronStyle: CSSProperties = { fontSize: 20, color: ACCENT, transition: 'transform 120ms', lineHeight: 1 }
// The find itself — primary, high-contrast.
const nameCell: CSSProperties = { fontWeight: 600, color: '#EAEFF4', textOverflow: 'ellipsis' }
// Type / reading frame — muted supporting text.
const metaCell: CSSProperties = { color: 'rgba(255,255,255,0.5)', textOverflow: 'ellipsis' }
// Numeric cells (length, position) — monospace + tabular so digits line up down the column.
const numCell: CSSProperties = { color: 'rgba(255,255,255,0.62)', fontVariantNumeric: 'tabular-nums', fontFamily: 'ui-monospace, monospace', textOverflow: 'ellipsis' }
const fileCell: CSSProperties = { color: ACCENT, textOverflow: 'ellipsis' }
// Strand: a compact horizontal-arrow chip — reads as direction, not as a disclosure caret.
const strandChip: CSSProperties = { flex: '0 0 auto', width: 22, height: 18, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 4, fontSize: 13, fontWeight: 700, lineHeight: 1 }
// The "N files" pill — clearly a badge, not a filename; the left chevron says it's expandable.
const countPill: CSSProperties = { display: 'inline-block', color: ACCENT, border: '1px solid rgba(127,178,229,0.35)', borderRadius: 10, padding: '1px 8px', fontWeight: 600, fontSize: 11.5, background: 'rgba(127,178,229,0.08)', cursor: 'pointer' }
// Expanded member files, indented under the group's name column.
const memberListStyle: CSSProperties = { paddingBottom: 3 }
const memberRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '3px 8px 3px 40px', borderRadius: 4, cursor: 'pointer', transition: 'background 90ms' }
const memberFileStyle: CSSProperties = { flex: 1, minWidth: 0, fontSize: 12, color: ACCENT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const overflowNoteStyle: CSSProperties = { padding: '6px', fontSize: 11, opacity: 0.55, fontStyle: 'italic' }
const emptyStyle: CSSProperties = { padding: 12, opacity: 0.6, fontSize: 12 }
const noFolderStyle: CSSProperties = { flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 80 }

/** The group pill: matches AND files, because a file can hold the same find more than once.
 *  "5 matches · 3 files", or just "2 matches" when they all sit in one file. */
export function groupCountLabel(g: { count: number; files: number }): string {
  return g.files > 1 ? `${g.count} matches · ${g.files} files` : `${g.count} matches`
}
