// The alignment window: pick reads, align them against the construct, read the result.
//
// The panel below it is SeqAligner's, ported (a project rule — chosen by looking at both candidates
// on real data). This file is the part that is OURS: getting the reads in through the app's own
// file route, running the aligner off the main thread, and shaping the result into what the panel
// reads. The panel itself is untouched apart from its store seam.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ToolResultApi } from '../../tools/toolTypes'
import { toolRoot, toolHeader, toolBody, toolMuted, toolNote } from '../../tools/toolWindowStyles'
import { CHROME_BORDER } from '../../ui/chromeColors'
import { pickAndParseReads, parseReadFiles, READ_ACCEPT, type LoadedRead } from '../loadReads'
import { pickViaInput } from '../../io/pickFiles'
import { FILE_DROP_CLAIM, isFileDrag } from '../../workspace/fileDropClaim'
import { runAlignment } from '../runAlignment'
import type { AlignResult } from '../alignReads'
import AlignmentPanel from './AlignmentPanel'
import { AlignmentStoreProvider } from './alignmentStore'
import type { Alignment, Feature, Sequence } from './types'
import { readRowsOf } from './alignmentRows'
import { formatNumber } from '../../util/formatNumber'
import type { AlignSession } from '../alignSession'
import { registerAlignSession } from '../alignSessionRegistry'
import { setAlignSelection } from '../alignSelectionRegistry'
import { useConfirm } from '../../workspace/confirmService'
import { alignNextStep, alignUnavailableReason } from './alignNextStep'
import DataLinkButton from '../../ui/DataLinkButton'

export interface AlignPayload {
  editorName: string
  docTitle: string
  reference: string
  referenceName: string
  referenceFeatures: Feature[]
  /** Whether the construct is a circle. A linear one must not be offered an origin re-cut. */
  circular: boolean
  /** Set when the window is a reopened `.seqaln`: its reads, ticks and alignment come back as saved. */
  session?: AlignSession
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'aligning'; done: number; total: number }
  /** The reads travel WITH the result: the list can be edited afterwards, and a panel that looked
   *  its traces up in the current list would show the wrong chromatogram under a read the moment
   *  one was removed. */
  | { kind: 'done'; result: AlignResult; reads: LoadedRead[] }
  | { kind: 'failed'; message: string }

/** One run, snapshotted at the moment Align was pressed. */
interface RunSpec {
  reads: LoadedRead[]
  /** Distinguishes two runs over the same reads, so pressing Align twice re-runs. */
  nonce: number
}

export default function AlignmentToolView({ payload, api }: { payload: AlignPayload; api: ToolResultApi }) {
  void api
  const saved = payload.session
  const [reads, setReads] = useState<LoadedRead[]>(() => saved?.reads ?? [])
  // WHICH of the loaded reads go into the next run. Adding a file ticks it — picking a file is
  // saying it belongs — but nothing is computed until Align is pressed (issue #113 follow-up).
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries((saved?.selected ?? []).map((id) => [id, true])),
  )
  const [run, setRun] = useState<RunSpec | null>(null)
  const [phase, setPhase] = useState<Phase>(() =>
    saved?.done
      ? {
          kind: 'done',
          result: saved.done.result,
          reads: [...saved.reads, ...(saved.done.extraReads ?? [])].filter((r) => saved.done!.readIds.includes(r.id)),
        }
      : { kind: 'idle' },
  )

  // SAVING (2026-09-27): the Workspace's Save / Save As asks this window for its session through
  // the registry. The getter reads a ref refreshed every render, so it always returns what is on
  // screen, and it is registered once — on mount, which is also when the Workspace records the
  // clean baseline for the close guard.
  const sessionRef = useRef<AlignSession | null>(null)
  sessionRef.current = {
    reference: {
      docTitle: payload.docTitle,
      reference: payload.reference,
      referenceName: payload.referenceName,
      referenceFeatures: payload.referenceFeatures,
      circular: payload.circular,
    },
    reads,
    selected: reads.filter((r) => selected[r.id]).map((r) => r.id),
    done:
      phase.kind === 'done'
        ? {
            readIds: phase.reads.map((r) => r.id),
            result: phase.result,
            // a read removed from the list after aligning still belongs to the alignment on screen
            extraReads: phase.reads.filter((r) => !reads.some((x) => x.id === r.id)),
          }
        : null,
  }
  useEffect(() => registerAlignSession(payload, () => sessionRef.current!), [payload])
  const [notes, setNotes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const abort = useRef<AbortController | null>(null)
  /** What was on screen before this run — restored if it is cancelled, so stopping a run by mistake
   *  does not also throw away the alignment that was already there. */
  const phaseBeforeRun = useRef<Phase>({ kind: 'idle' })

  const fileInput = useRef<HTMLInputElement>(null)

  const takeFiles = useCallback(async (files: File[]) => {
    if (!files.length) return
    setBusy(true)
    try {
      const { reads: added, failed } = await parseReadFiles(files)
      setNotes(failed)
      if (added.length) {
        setReads((prev) => [...prev, ...added])
        setSelected((prev) => ({ ...prev, ...Object.fromEntries(added.map((r) => [r.id, true])) }))
      }
    } finally {
      setBusy(false)
    }
  }, [])

  // Same two-route rule as everywhere else (issue #101): the dialog comes from the main process
  // where there is one, and the hidden input is the WEB build's route — not a message telling the
  // user to go elsewhere, which is what this window shipped with for an hour and left the browser
  // unable to add a single read.
  const addReads = useCallback(() => {
    void pickAndParseReads()
      .then(({ reads: added, failed, noNativeDialog }) => {
        if (noNativeDialog) return pickViaInput(fileInput.current, 'sequencing-reads')
        setNotes(failed)
        if (added.length) {
          setReads((prev) => [...prev, ...added])
          setSelected((prev) => ({ ...prev, ...Object.fromEntries(added.map((r) => [r.id, true])) }))
        }
      })
      .catch((err: Error) => setNotes([err.message]))
  }, [])

  // Removing a read discards its loaded file (it has to be picked again), so it asks first — a project
  // rule. The × sits right beside the tick box of a densely packed pill row, and the audit of
  // 2026-10-10 found it hit by accident. Unticking is the non-destructive way to leave a read out.
  const confirm = useConfirm()
  const removeRead = useCallback((id: string, name: string) => {
    void confirm({
      title: 'Remove this read?',
      message: `${name} is removed from the list. Deselect it instead to exclude it from the next alignment.`,
      confirmLabel: 'Remove',
      danger: true,
    }).then((ok) => {
      if (!ok) return
      setReads((prev) => prev.filter((r) => r.id !== id))
      setSelected((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
    })
  }, [confirm])

  const toggleRead = useCallback((id: string) => {
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }))
  }, [])
  const setAllSelected = useCallback(
    (on: boolean) => setSelected(Object.fromEntries(reads.map((r) => [r.id, on]))),
    [reads],
  )

  // DROPPING READS ON THIS WINDOW ADDS THEM (issue #113). The files take the SAME route as the
  // dialog — `takeFiles` — so a dropped read and a picked one cannot be treated differently.
  // `dragDepth` counts enter/leave because every child element fires its own pair: without it the
  // hint flickers off the moment the pointer crosses a chip.
  const [dropping, setDropping] = useState(false)
  const dragDepth = useRef(0)
  const onDragEnter = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e.nativeEvent)) return
    e.preventDefault()
    e.stopPropagation()
    dragDepth.current += 1
    setDropping(true)
  }, [])
  const onDragOver = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e.nativeEvent)) return
    // The workspace stands down for a claimed drop, so this window owns the whole gesture — which
    // means it must say the drop is allowed itself, on every dragover.
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
  }, [])
  const onDragLeave = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e.nativeEvent)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDropping(false)
  }, [])
  const onDrop = useCallback(
    (e: React.DragEvent) => {
      if (!isFileDrag(e.nativeEvent)) return
      e.preventDefault()
      e.stopPropagation()
      dragDepth.current = 0
      setDropping(false)
      void takeFiles(Array.from(e.dataTransfer.files ?? []))
    },
    [takeFiles],
  )

  // THE ALIGNMENT RUNS WHEN IT IS ASKED FOR, NOT WHENEVER THE LIST CHANGES (2026-08-25:
  // adding a file started computing immediately, so a file picked by mistake could not be taken
  // back out before the machine had already worked on it). The reads are STAGED — added, ticked,
  // unticked, removed — and `run` is the snapshot taken at the moment Align is pressed. Same rule
  // the digest comparator already follows for plasmids, and for the same reason: a selection is
  // not an instruction.
  //
  // The chosen reads live IN the snapshot rather than being looked up here, so editing the list
  // while a run is going cannot change what that run is computing.
  useEffect(() => {
    if (!run) return
    const chosen = run.reads
    const ctl = new AbortController()
    abort.current = ctl
    setPhase({ kind: 'aligning', done: 0, total: chosen.length })
    runAlignment(
      payload.reference,
      chosen.map((r) => ({ id: r.id, name: r.name, sequence: r.sequence })),
      {
        signal: ctl.signal,
        circularReference: payload.circular,
        // KEEP EVERY INSERTED BASE. The inherited default (0.5) drops an insertion column fewer
        // than half the covering reads carry — contig-assembly logic, where a singleton insertion
        // is noise. Here the reads may come from DIFFERENT clones and a singleton insertion is the
        // finding. Measured on the eight KFI reads: at 0.5 the display silently loses 239 bases the
        // reads do have (one read loses 77); at 0 nothing is lost and the alignment is 4573 columns
        // instead of 4487 (dev/align-verify/insertion-support-census.mjs).
        minSupport: 0,
        onProgress: (done, total) => setPhase({ kind: 'aligning', done, total }),
      },
    )
      .then((result) => {
        if (!ctl.signal.aborted) setPhase({ kind: 'done', result, reads: chosen })
      })
      .catch((e: Error) => {
        if (e.message !== 'cancelled') setPhase({ kind: 'failed', message: e.message })
      })
    return () => ctl.abort()
  }, [run, payload.reference, payload.circular])

  const chosenReads = useMemo(() => reads.filter((r) => selected[r.id]), [reads, selected])

  const startAlign = useCallback(() => {
    if (!chosenReads.length) return
    phaseBeforeRun.current = phase
    abort.current?.abort()
    setRun({ reads: chosenReads, nonce: Date.now() })
  }, [chosenReads, phase])

  // Stopping puts back what was on screen before — a run stopped by mistake should not also clear
  // the alignment that was already there.
  const stopAlign = useCallback(() => {
    abort.current?.abort()
    setRun(null)
    setPhase(phaseBeforeRun.current)
  }, [])

  // Is the alignment on screen still the one the ticked reads describe? Compared by ID SET, not by
  // count: swapping one read for another leaves the count alone and is a different alignment.
  const alignedIds = phase.kind === 'done' ? phase.reads.map((r) => r.id).join(',') : null
  const stale = alignedIds !== null && alignedIds !== chosenReads.map((r) => r.id).join(',')

  const longestRead = useMemo(
    () => (phase.kind === 'done' ? phase.reads.reduce((m, r) => Math.max(m, r.sequence.length), 0) : 0),
    [phase],
  )

  // Shape our result into what the ported panel reads.
  const store = useMemo(() => {
    if (phase.kind !== 'done') return null
    const r = phase.result
    const alignment: Alignment = {
      id: 'alignment',
      label: `${payload.referenceName} + ${r.reads.length} read${r.reads.length === 1 ? '' : 's'}`,
      referenceAligned: r.referenceAligned,
      ref: {
        id: 'ref',
        name: payload.referenceName,
        fileType: 'genbank',
        features: payload.referenceFeatures,
        alignedSeq: r.referenceAligned,
      },
      queries: readRowsOf(r),
    }
    const sequences: Sequence[] = [
      {
        id: 'ref',
        name: payload.referenceName,
        sequence: payload.reference,
        fileType: 'genbank',
        quality: null,
        traceData: null,
        features: payload.referenceFeatures,
      },
      ...phase.reads.map((rd) => ({
        id: rd.id,
        name: rd.name,
        sequence: rd.sequence,
        fileType: 'ab1' as const,
        quality: rd.quality,
        traceData: rd.traceData,
        features: [],
        rawLength: rd.rawLength,
        trimStart: rd.trimStart,
        trimEnd: rd.trimEnd,
      })),
    ]
    return {
      alignments: [alignment],
      activeAlignmentId: alignment.id,
      sequences,
      setActiveAlignmentId: () => {},
      removeAlignment: () => {},
      setShowAlignmentPanel: () => {},
    }
  }, [phase, payload])

  const readPills = reads.map((r) => (
    <span
      key={r.id}
      style={selected[r.id] ? readChip : { ...readChip, ...readChipOff }}
      title={`${r.fileName} · ${r.rawLength} bases, ${r.sequence.length} after trimming`}
    >
      <input
        type="checkbox"
        checked={!!selected[r.id]}
        onChange={() => toggleRead(r.id)}
        aria-label={`Include ${r.name}`}
        style={{ margin: '0 4px 0 0' }}
      />
      {r.name}
      <span style={{ ...toolMuted, marginLeft: 6 }}>{formatNumber(r.sequence.length)}</span>
      <button onClick={() => removeRead(r.id, r.name)} style={chipRemove} aria-label={`Remove ${r.name}`}>
        ×
      </button>
    </span>
  ))

  const stepPhase = phase.kind === 'done' || phase.kind === 'aligning' || phase.kind === 'failed' ? phase.kind : 'idle'
  const next = alignNextStep({ readCount: reads.length, chosenCount: chosenReads.length, phase: stepPhase, stale, busy })
  const alignReason = alignUnavailableReason({ readCount: reads.length, chosenCount: chosenReads.length, busy })

  return (
    <div
      style={dropping ? { ...toolRoot, outline: '2px dashed #6366f1', outlineOffset: -4 } : toolRoot}
      {...{ [FILE_DROP_CLAIM]: 'reads' }}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div style={{ ...toolHeader, gap: 12, flexWrap: 'wrap' }}>
        <span data-tour="align-reference">
          Reference: <strong>{payload.docTitle}</strong>{' '}
          <span style={toolMuted}>{formatNumber(payload.reference.length)} bp</span>
        </span>
        {/* F6/N5/R61: real buttons (#54), and only the ONE next required step is blue (#61): Add reads while none are listed, Align once
            reads are chosen, Export FASTA in the panel once the result is current. They were inline-styled lookalikes; a disabled Align
            looked the same as an enabled one, so pressing it with no reads seemed to do nothing (N5). */}
        {/* G1: the user's reads come in here: the data-link button, blue while adding reads is the next step (#61 wins), else gold. */}
        <DataLinkButton what="reads" next={next === 'add'} linked={reads.length > 0} onClick={addReads} disabled={busy} title="Add sequencing reads (.ab1, FASTA, FASTQ, GenBank)" dataTour="align-add" />
        {/* The web build's route. In Electron the dialog comes from the main process instead — see
            addReads. Never the only route, and never a message in place of one. */}
        <input
          ref={fileInput}
          type="file"
          accept={READ_ACCEPT}
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            void takeFiles(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        {phase.kind === 'aligning' ? (
          <button type="button" onClick={stopAlign} className="bp3-button">
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={startAlign}
            className={`bp3-button bp3-icon-play${next === 'align' ? ' bp3-intent-primary' : ''}`}
            data-tour="align-run"
            disabled={alignReason !== null}
            title={alignReason ?? 'Align the selected reads to the construct'}
          >
            {`Align ${chosenReads.length || ''} read${chosenReads.length === 1 ? '' : 's'}`.replace('  ', ' ')}
          </button>
        )}
        <span style={toolMuted}>
          {busy
            ? 'Reading files…'
            : dropping
              ? 'Drop reads here'
              : reads.length === 0
                ? 'No reads'
                : `${chosenReads.length} of ${reads.length} selected`}
          {phase.kind === 'aligning' && ` · aligning ${phase.done}/${phase.total}…`}
          {phase.kind === 'failed' && ` · ${phase.message}`}
        </span>
        {reads.length > 1 && phase.kind !== 'aligning' && (
          <span style={toolMuted}>
            <button onClick={() => setAllSelected(true)} style={linkButton}>
              All
            </button>
            {' · '}
            <button onClick={() => setAllSelected(false)} style={linkButton}>
              None
            </button>
          </span>
        )}
      </div>

      {notes.length > 0 && <div style={toolNote}>{notes.join(' · ')}</div>}

      {/* The shown alignment is kept when the selection changes — it is still a true answer, just
          to a question that is no longer the one being asked. Saying so beats clearing the panel
          (which would look like the reads had been lost) and beats re-running unasked. */}
      {stale && phase.kind !== 'aligning' && (
        <div style={toolNote}>
          The alignment below does not reflect the current selection.
        </div>
      )}

      {/* ORDINARY INSERTIONS ARE NOT ANNOUNCED (issue #110). A count of the positions where the reads
          carry a base the construct does not was written for #103 and removed on sight: "yeah thats
          cool but i see that myself! also its not helpful" — the insertions are drawn in the panel,
          which is the whole point of looking at an alignment, and 24 of them on a Sanger set is the
          error rate rather than a finding. What stays is the one case the reader canNOT see, because
          it is a statement about the CONSTRUCT and not about a column: a read longer than the
          construct itself. `insertionsAfter` keeps carrying the positions — the panel needs them —
          it is only the sentence that is gone. */}
      {phase.kind === 'done' && (() => {
        const refLen = payload.reference.length
        const beyond = phase.result.insertionsAfter.filter((p) => p >= refLen).length
        if (beyond === 0) return null
        return (
          <div style={toolNote}>
            {formatNumber(beyond)} {beyond === 1 ? 'base' : 'bases'} beyond the end of the construct.
            {longestRead > refLen &&
              ` Longest read: ${formatNumber(longestRead)} bp; construct: ${formatNumber(refLen)} bp.`}
          </div>
        )
      })()}

      {/* The read pills. Once an alignment is on screen they sit in the panel's own header row
          (headerLeft) instead of a strip of their own (2026-09-27: bars that only eat space);
          before that there is no panel, so they stay here. */}
      {reads.length > 0 && !store && <div style={readStrip}>{readPills}</div>}

      <div style={{ ...toolBody, padding: 0, flex: 1, minHeight: 0 }}>
        {store ? (
          <AlignmentStoreProvider value={store}>
            <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <AlignmentPanel headerLeft={reads.length > 0 ? readPills : null} onBasesSelected={(s) => setAlignSelection(payload, s)} exportIsNextStep={next === 'export'} />
            </div>
          </AlignmentStoreProvider>
        ) : (
          // F6: the hint where the result will appear, in a size that is read (it was 13 px slate on black).
          <div style={{ ...emptyState, fontSize: 16, color: '#cbd5e1' }}>
            {phase.kind === 'aligning'
              ? `Aligning ${phase.done} of ${phase.total} reads…`
              : phase.kind === 'failed'
                ? phase.message
                : reads.length === 0
                  ? 'Drop sequencing reads here (.ab1, FASTA, FASTQ, GenBank)'
                  : 'Select reads and align.'}
          </div>
        )}
      </div>
    </div>
  )
}

const linkButton: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: 'inherit',
  cursor: 'pointer',
  font: 'inherit',
  padding: 0,
  textDecoration: 'underline',
}

const readStrip: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  padding: '6px 12px',
  borderBottom: `1px solid ${CHROME_BORDER}`,
}

const readChip: React.CSSProperties = {
  alignItems: 'center',
  background: 'rgba(99,102,241,0.14)',
  border: '1px solid rgba(99,102,241,0.35)',
  borderRadius: 4,
  color: '#c7d2fe',
  display: 'inline-flex',
  fontSize: 11,
  gap: 2,
  padding: '2px 4px 2px 8px',
}

/** An unticked read stays in the list and says so by going quiet — it is staged, not gone. */
const readChipOff: React.CSSProperties = {
  background: 'transparent',
  border: `1px solid ${CHROME_BORDER}`,
  color: '#94a3b8',
}

const chipRemove: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#94a3b8',
  cursor: 'pointer',
  fontSize: 14,
  lineHeight: 1,
  padding: '0 4px',
}

const emptyState: React.CSSProperties = {
  alignItems: 'center',
  color: '#64748b',
  display: 'flex',
  fontSize: 13,
  height: '100%',
  justifyContent: 'center',
  padding: 24,
  textAlign: 'center',
}
