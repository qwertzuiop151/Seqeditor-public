// The 'codon' result window: pick context/strategy live, see the optimized sequence with CAI/GC
// before-vs-after, then either open it as a new sequence or (review-then-apply) replace the source
// selection in place. Optimization is length-preserving, so the in-place replace is safe.
//
// DELIBERATELY NO MAP IN THIS WINDOW. One was embedded here for a few hours on 2026-07-26 because a
// note in the project rules said "the codon window loads the real Linear Map live" — that note was itself a
// misreading: the live map pointed at as an EXAMPLE lives in the GC-content window. Do not
// add a map here unless one is asked for.
import { useMemo, useState, type CSSProperties } from 'react'
import type { ToolResultApi } from '../toolTypes'
import { optimizeSequence } from './pipeline'
import { BUILTIN_TABLES, builtinTable, type CodonContext } from './codonTables'
import { defaultConstraintSet, forbiddenMotifConstraint } from './constraints'
import AvoidSitesPicker from './AvoidSitesPicker'
import { labelMap, loadAvoidMotifs, saveAvoidMotifs, type AvoidMotif } from './avoidMotifs'
import CodonTableFetchPanel from './CodonTableFetchPanel'
import { removeCustomCodonTable, useCustomCodonTables } from './customCodonTables'
import { useConfirm } from '../../workspace/confirmService'
import { DEFAULT_TOP_CAI, type StrategyName } from './strategies'
import { REPEAT_UNIT } from './analysis'
import { MAX_OPTIMIZE_BASES } from './maxOptimizeBases'
import { constructPositionOf, readingFrameLine, replacementFor, type CodingWindow } from './codingWindow'
import { optimizedConstructOf, type SourceAnnotations } from './optimizedConstruct'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import { formatBp, formatNumber } from '../../util/formatNumber'
import { useDebouncedValue } from '../../util/useDebouncedValue'
import { CHROME_BG } from '../../ui/chromeColors'
import { TOOL_BODY_PADDING, toolRoot, toolHeader, toolBody, toolStickyFooter } from '../toolWindowStyles'
import { stepButton } from '../../ui/nextStep'
import { opensAMap } from '../../ui/opensAMap'

export interface CodonPayload {
  /** What the optimizer reads: the coding-strand bases of the whole codons of the CDS the selection covers, or the selection itself when no CDS annotation overlaps it. */
  inputSequence: string
  docTitle: string
  editorName: string
  selection: { start: number; end: number } | null
  /** Length of the construct: positions are counted round the origin with it. */
  seqLen?: number
  /** The reading frame the selection was read through (strand, codon_start, exons of the CDS annotation); absent: the selection, plus strand, frame 0. See codingWindow.ts. */
  coding?: CodingWindow
  /** The annotations of the construct when the window opened (the editor's own objects): "Open as new construct" carries those that lie in the bases it holds (optimizedConstruct.ts). */
  annotations?: SourceAnnotations
}

export default function CodonView({ payload, api }: { payload: CodonPayload; api: ToolResultApi }) {
  const confirm = useConfirm()
  const customTables = useCustomCodonTables()
  const [hostId, setHostId] = useState<string>('chloroplast')
  const [fetchOpen, setFetchOpen] = useState(false)
  const selectedCustom = customTables.find((t) => t.id === hostId) ?? null
  const builtinContext: CodonContext = BUILTIN_TABLES.some((b) => b.context === hostId) ? (hostId as CodonContext) : 'chloroplast'
  const effectiveHostId = selectedCustom ? selectedCustom.id : builtinContext
  // Organelle tables (chloroplast, plastid, mitochondrion) use the wider AT-rich GC window (0.20..0.55); nuclear/genomic tables use 0.25..0.70.
  const constraintContext = selectedCustom
    ? selectedCustom.compartment === 'chloroplast' || selectedCustom.compartment === 'plastid'
      ? 'chloroplast'
      : selectedCustom.compartment === 'mitochondrion'
        ? 'plant_mitochondrion'
        : 'nuclear'
    : builtinContext
  const activeTable = useMemo(() => (selectedCustom ? selectedCustom.table : builtinTable(builtinContext)), [selectedCustom, builtinContext])
  // TOP CAI IS THE DEFAULT (2026-08-28: otherwise the same amino-acid sequence always gets
  // the same nucleotide sequence, which can lead to recombination etc.). One best
  // codon per amino acid means one spelling per amino acid, so every repeated dipeptide is a
  // byte-identical 6 bp string BY CONSTRUCTION — the repeat content of the output is a property of
  // the protein's composition, not of chance. Measured over 651 CDS from the corpus, three seeds:
  // repeated 8 bp stretches median 23 -> 7, longest direct repeat 11 -> 9.3 bp, CAI 0.999 -> 0.867,
  // 642 of 651 improved. Max CAI stays one selection away for anyone who wants the maximum index.
  const [strategy, setStrategy] = useState<StrategyName>('top_cai')
  const [seed, setSeed] = useState(1)
  // How far below the best codon a synonym may sit and still be sampled ('top_cai' only).
  const [wMin, setWMin] = useState(DEFAULT_TOP_CAI.wMin)
  const sampled = strategy === 'frequency_matched' || strategy === 'top_cai'
  // The optimizer is expensive (~O(n³)) and runs SYNCHRONOUSLY in the useMemo below, so binding it
  // straight to the seed input froze the window on every keystroke. Measured at the current
  // MAX_OPTIMIZE_BASES = 3000 cap: ~1.0 s for a typical CDS, ~2.7 s for a tandem repeat. The input
  // stays responsive; only this debounced copy drives the run. Context/strategy are single clicks,
  // so they still apply immediately.
  const [debouncedSeed] = useDebouncedValue(seed, 400)
  const seedPending = sampled && debouncedSeed !== seed

  // Restriction sites the result must not contain. A standing lab preference, so it
  // is restored from localStorage rather than re-entered per run.
  const [avoid, setAvoid] = useState<AvoidMotif[]>(() => loadAvoidMotifs())
  const setAvoidPersisted = (next: AvoidMotif[]) => {
    setAvoid(next)
    saveAvoidMotifs(next)
  }
  const avoidKey = avoid.map((m) => m.motif).join(',')

  const result = useMemo(() => {
    try {
      const base = defaultConstraintSet(constraintContext)
      // The avoid list is an ADDITIONAL positional constraint, so the repair loop treats a forbidden
      // site exactly like a homopolymer or a hairpin: swap synonymous codons until it is gone.
      const constraints = avoid.length
        ? {
            ...base,
            positional: [
              ...base.positional,
              forbiddenMotifConstraint(avoid.map((m) => m.motif), 'forbidden-site', labelMap(avoid)),
            ],
          }
        : base
      return {
        ok: true as const,
        r: optimizeSequence({
          sequence: payload.inputSequence,
          isProtein: false,
          table: activeTable,
          strategy,
          seed: sampled ? debouncedSeed : null,
          constraints,
          context: constraintContext,
          topCai: { ...DEFAULT_TOP_CAI, wMin },
        }),
      }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message }
    }
    // avoidKey stands in for the array identity (the motifs are read from `avoid` above).
  }, [payload.inputSequence, activeTable, constraintContext, strategy, debouncedSeed, wMin, avoidKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // INDEPENDENT check of the output, not a reading of the optimizer's own bookkeeping. The lesson
  // from the ATA=Met bug (issue #15) is that a self-check sharing the machinery it checks can pass
  // while being wrong; here the finished DNA is simply searched again for the forbidden motifs.
  const remaining = useMemo(() => {
    if (!result.ok || avoid.length === 0) return []
    // `start` is the position in the CONSTRUCT (constructPositionOf), not the index in the optimized stretch: the header says where the stretch begins, and a site at 2,151 of a stretch
    // that begins at 2,001 was named "at 151" (review finding cs1-14).
    return forbiddenMotifConstraint(avoid.map((m) => m.motif), 'forbidden-site', labelMap(avoid))
      .violations(result.r.optimizedDna)
      .map((v) => ({ detail: v.detail, start: constructPositionOf(payload, v.start, v.end) }))
  }, [result, avoidKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // How many of those sites the INPUT had. "(none was present to begin with)" used to hang on whether
  // any codon changed — so a CDS without a BamHI site, optimised, read as "BamHI removed" (newcomer
  // audit 2026-10-10: pDC044 has 0× GGATCC, and the student took the green box as her task done).
  const presentBefore = useMemo(() => {
    if (avoid.length === 0) return 0
    return forbiddenMotifConstraint(avoid.map((m) => m.motif), 'forbidden-site', labelMap(avoid))
      .violations(payload.inputSequence).length
  }, [payload.inputSequence, avoidKey]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!result.ok) return <div style={{ padding: 16, color: '#e8ecf2' }}>Optimization failed: {result.error}</div>
  const r = result.r
  const canReplace = !!payload.selection && r.optimizedDna.length === payload.inputSequence.length

  // The new construct is a GenBank record: the optimized bases with the annotations of the construct they were read from, at their new places (a FASTA has no place for them; optimizedConstruct.ts).
  const openAsNew = () => {
    const title = payload.docTitle.replace(/\.(gb|gbk|gp|fasta|fa|txt|sbd)$/i, '')
    const built = optimizedConstructOf({
      name: `${title}_optimized`,
      optimizedDna: r.optimizedDna,
      inputSequence: payload.inputSequence,
      selection: payload.selection,
      seqLen: payload.seqLen,
      coding: payload.coding,
      annotations: payload.annotations,
    })
    api.openFile(`${built.name}.gb`, genbankTextOfRebuilt({ name: built.name, sequence: built.sequence, circular: built.circular, features: built.features }))
    // a primer annotation that was not carried is said, not dropped in silence
    if (built.droppedPrimers.length) {
      window.toastr?.info(`${built.droppedPrimers.length} primer annotation${built.droppedPrimers.length === 1 ? '' : 's'} not carried (${built.droppedPrimers.join(', ')}): only a part of the primer lies in the new construct, or a base it covers was changed.`, 'Codon optimization')
    }
  }

  // The confirmation lives in replaceRange (Workspace), not here: only that layer knows whether the
  // substitution invalidates primer annotations, and its old wording here ("features preserved") was
  // no longer true once primers over the rewritten bases started being dropped. One dialog, accurate
  // text — asking twice for one action would be worse than not asking at all.
  const doReplace = () => {
    // The result goes back where it was read from, and carries the bases it was read from: replaceRange refuses a construct that has changed since this window opened
    // (an edit upstream moved the CDS; review finding cs1-04). Through a CDS frame only the changed bases are written, at their places (codingWindow.ts).
    const write = replacementFor(payload, r.optimizedDna)
    if (!write) return
    void api.replaceRange(payload.editorName, write.start, write.end, write.newSeq, { expected: write.expected })
  }

  const caiTxt = (x: number | null) => (x == null ? '-' : x.toFixed(3))
  const pct = (x: number) => (x * 100).toFixed(1) + '%'

  return (
    <div style={root}>
      <div style={header}>
        <strong>Codon optimization</strong>
        {/* Say exactly WHICH bases are being optimized, and that there is a ceiling. The optimizer
            refuses above MAX_OPTIMIZE_BASES rather than silently optimizing a prefix, so the user
            should learn the limit here rather than by running into it. */}
        <span style={{ opacity: 0.6, fontSize: 12 }}>
          {formatBp(payload.inputSequence.length)}{' '}
          {payload.selection
            ? `(selection ${formatNumber(payload.selection.start + 1)}-${formatNumber(payload.selection.end + 1)})`
            : '(whole sequence)'}{' '}
          · max. {formatBp(MAX_OPTIMIZE_BASES)}
        </span>
      </div>

      <div style={frameNote}>
        <strong>Reading frame:</strong> {readingFrameLine(payload)}
      </div>

      <div style={controls}>
        <div style={field} title="Expression host; its codon usage determines codon choice" data-tour="codon-host">
          <span style={lbl}>Host</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <select aria-label="Host" value={effectiveHostId} onChange={(e) => setHostId(e.target.value)} style={input}>
              {customTables.length > 0 ? (
                <>
                  <optgroup label="Built-in">
                    {BUILTIN_TABLES.map((b) => (
                      <option key={b.context} value={b.context}>
                        {b.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Downloaded">
                    {customTables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </optgroup>
                </>
              ) : (
                BUILTIN_TABLES.map((b) => (
                  <option key={b.context} value={b.context}>
                    {b.label}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              className={`bp3-button bp3-small${fetchOpen ? ' bp3-active' : ''}`}
              aria-expanded={fetchOpen}
              onClick={() => setFetchOpen((v) => !v)}
              title="Search and download a codon usage table from FDA CoCoPUTs"
            >
              Fetch table…
            </button>
            {selectedCustom && (
              <button
                type="button"
                className="bp3-button bp3-small"
                title={`Remove ${selectedCustom.label} from saved codon tables`}
                onClick={() => {
                  void (async () => {
                    const ok = await confirm({
                      title: 'Remove codon usage table',
                      message: `Remove ${selectedCustom.label} from saved codon usage tables?`,
                      confirmLabel: 'Remove',
                      danger: true,
                    })
                    if (!ok) return
                    removeCustomCodonTable(selectedCustom.id)
                    setHostId('chloroplast')
                  })()
                }}
              >
                Remove
              </button>
            )}
          </div>
        </div>
        <label style={field} data-tour="codon-strategy">
          <span style={lbl} title="Codon selection per amino acid">Strategy</span>
          <select value={strategy} onChange={(e) => setStrategy(e.target.value as StrategyName)} style={input}>
            <option value="max_cai">Max. CAI</option>
            <option value="top_cai">Top CAI</option>
            <option value="frequency_matched">Frequency-matched</option>
          </select>
        </label>
        {strategy === 'top_cai' && (
          <label style={field}>
            <span style={lbl} title="Codons within this range of the best are used; wider means fewer repeats, narrower a higher CAI">Codon choice</span>
            <select value={String(wMin)} onChange={(e) => setWMin(Number(e.target.value))} style={input}>
              <option value="0.7">Near-best only</option>
              <option value="0.5">Balanced</option>
              <option value="0.3">Wide</option>
            </select>
          </label>
        )}
        {sampled && (
          <label style={field}>
            <span style={lbl} title="Random seed; the same seed gives the same sequence">Seed</span>
            <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} style={{ ...input, width: 80 }} />
          </label>
        )}
        {seedPending && (
          <span style={{ ...lbl, alignSelf: 'center' }} aria-live="polite">computing…</span>
        )}
        <AvoidSitesPicker value={avoid} onChange={setAvoidPersisted} dataTour="codon-avoid" />
      </div>

      {fetchOpen && (
        <CodonTableFetchPanel
          onAdded={(entry) => {
            setHostId(entry.id)
            setFetchOpen(false)
          }}
          onClose={() => setFetchOpen(false)}
        />
      )}

      {selectedCustom && (
        <div style={hint} data-codon-custom-provenance="">
          Source: FDA CoCoPUTs ({selectedCustom.source}, TaxID {selectedCustom.taxid}) · {formatNumber(selectedCustom.nCds)} CDS · {formatNumber(selectedCustom.nCodons)} codons · GC {selectedCustom.gc.toFixed(1)}% · GC3 {selectedCustom.gc3.toFixed(1)}%
        </div>
      )}

      {strategy === 'top_cai' && (
        <div style={hint}>
          Fewer direct repeats than Max. CAI at a similar CAI.
        </div>
      )}

      {effectiveHostId === 'plant_mitochondrion' && (
        <div style={warn}>
          ⚠ C→U RNA editing is not modelled; the input must correspond to the edited protein.
        </div>
      )}

      {selectedCustom && selectedCustom.compartment === 'mitochondrion' && (
        <div style={warn}>
          ⚠ Uses the standard genetic code (NCBI table 1); C→U RNA editing and non-standard mitochondrial genetic codes are not modelled.
        </div>
      )}

      <div style={body} data-fit-scroll>
        <table style={statTable} data-tour="codon-result">
          <thead>
            <tr><th style={th}></th><th style={th}>Before</th><th style={th}>After</th></tr>
          </thead>
          <tbody>
            <tr><td style={td} title="Codon adaptation index (0-1)">CAI</td><td style={td}>{caiTxt(r.caiBefore)}</td><td style={{ ...td, color: '#8FCB9B' }}>{caiTxt(r.caiAfter)}</td></tr>
            <tr><td style={td}>GC</td><td style={td}>{r.gcBefore ? pct(r.gcBefore.gc) : '-'}</td><td style={td}>{pct(r.gcAfter.gc)}</td></tr>
            <tr><td style={td} title="GC content at the third codon position">GC3</td><td style={td}>{r.gcBefore ? pct(r.gcBefore.gc3) : '-'}</td><td style={td}>{pct(r.gcAfter.gc3)}</td></tr>
            {/* A stretch that occurs twice on the same strand is where a construct can lose
                everything between the two copies, so the count is on the row rather than left to be
                found in the lab. */}
            <tr>
              <td style={td}>Longest direct repeat</td>
              <td style={td}>{r.repeatsBefore ? formatBp(r.repeatsBefore.longest) : '-'}</td>
              <td style={td}>{formatBp(r.repeatsAfter.longest)}</td>
            </tr>
            <tr>
              <td style={td}>Repeated {REPEAT_UNIT} bp sequences</td>
              <td style={td}>{r.repeatsBefore ? formatNumber(r.repeatsBefore.repeatedUnits) : '-'}</td>
              <td style={td}>{formatNumber(r.repeatsAfter.repeatedUnits)}</td>
            </tr>
          </tbody>
        </table>
        <div style={{ fontSize: 12, opacity: 0.75 }}>
          {r.change ? `${r.change.codonsChanged}/${r.change.codonsCompared} codons changed (${pct(r.change.fractionChanged)})` : ''}
          {r.unresolved.length > 0 && ` · ${r.unresolved.length} unresolved constraint(s)`}
          {r.usedSeed != null && ` · seed ${r.usedSeed}`}
          {strategy === 'top_cai' && ` · ${r.meanChoices.toFixed(2)} codons per amino acid on average`}
        </div>
        {/* What the optimizer says of its own input, e.g. the bases at the end that do not form a whole codon and are carried through unchanged. */}
        {r.warnings.map((text) => (
          <div key={text} style={{ fontSize: 12, opacity: 0.75 }}>
            {text}
          </div>
        ))}

        {/* Did the avoid list actually work? Say it either way — "I asked for no BsaI site" must not
            be answered by silence, and a site that CANNOT be removed (it sits in a fixed start codon,
            or the protein leaves no synonymous alternative) has to be named, with its position. */}
        {avoid.length > 0 && (
          <div style={remaining.length === 0 ? okNote : warnNote}>
            {remaining.length === 0 ? (
              <>
                ✓ No {avoid.map((m) => m.label).join(', ')} site in the optimized sequence
                {presentBefore === 0 ? ' (none in the input)' : ''}.
              </>
            ) : (
              <>
                ⚠ {remaining.length} site{remaining.length === 1 ? '' : 's'} not removable:{' '}
                {remaining.map((v) => `${v.detail} at ${formatNumber(v.start + 1)}`).join(', ')}
              </>
            )}
          </div>
        )}

        <div>
          <div style={lbl}>Optimized sequence</div>
          <div style={seqBox}>{r.optimizedDna}</div>
        </div>

        {/* the action row stays at the bottom edge while a long result scrolls (30.11.2026, a project rule) */}
        <div style={{ display: 'flex', gap: 8, ...toolStickyFooter(CHROME_BG, TOOL_BODY_PADDING) }}>
          {/* The result is on screen at once, so the next required step is to take it out: the non-destructive way is the blue (UI prototype R61); replacing the selection is the other way and stays ordinary. */}
          <button type="button" className={opensAMap(stepButton(true, false))} data-tour="codon-open" onClick={openAsNew}>Open as new construct</button>
          <button type="button" className={stepButton(false, false)} onClick={doReplace} disabled={!canReplace} title={canReplace ? 'Replace the selection in the construct' : 'Select a region in the construct'}>
            Replace selection
          </button>
        </div>
      </div>
    </div>
  )
}

// Shared tool-window chrome (../toolWindowStyles).
const root = toolRoot
const header = toolHeader
const controls: CSSProperties = { display: 'flex', gap: 12, flexWrap: 'wrap', padding: '10px 12px', alignItems: 'flex-end' }
const field: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3 }
const lbl: CSSProperties = { fontSize: 11, opacity: 0.6 }
const input: CSSProperties = { background: '#0e1116', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 4, color: '#e8ecf2', font: '13px system-ui', padding: '4px 6px' }
const hint: CSSProperties = { margin: '0 12px 8px', fontSize: 12, opacity: 0.7, lineHeight: 1.4 }
const frameNote: CSSProperties = { margin: '8px 12px 0', fontSize: 12, opacity: 0.85, lineHeight: 1.4 }
const warn: CSSProperties = { margin: '0 12px 8px', padding: '8px 10px', background: '#3a2f1a', border: '1px solid #6b5320', borderRadius: 4, fontSize: 12, lineHeight: 1.4 }
// Tighter top padding: the controls row sits directly under the header here.
const body: CSSProperties = { ...toolBody, padding: '4px 12px 12px' }
const statTable: CSSProperties = { borderCollapse: 'collapse', fontSize: 13, width: 'fit-content' }
const th: CSSProperties = { textAlign: 'left', padding: '4px 16px 4px 0', opacity: 0.7, fontWeight: 600 }
const td: CSSProperties = { padding: '3px 16px 3px 0', fontVariantNumeric: 'tabular-nums' }
const noteBase: CSSProperties = { fontSize: 12, lineHeight: 1.45, padding: '6px 9px', borderRadius: 4 }
const okNote: CSSProperties = {
  ...noteBase,
  color: '#8FCB9B',
  background: 'rgba(143,203,155,0.10)',
  border: '1px solid rgba(143,203,155,0.35)',
}
const warnNote: CSSProperties = {
  ...noteBase,
  color: '#e4a15c',
  background: 'rgba(228,161,92,0.10)',
  border: '1px solid rgba(228,161,92,0.35)',
}
const seqBox: CSSProperties = { marginTop: 3, maxHeight: 140, overflow: 'auto', background: '#0e1116', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4, padding: 8, font: '12px/1.5 monospace', wordBreak: 'break-all' }
