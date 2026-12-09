// The RNA folding window: the secondary structure of a region of a construct as the RNAfold web server shows it (minimum free energy structure, centroid structure, base-pair probabilities, mountain plot), folded in a
// worker (rnaFoldClient.ts) so the program stays usable, with a limit on the length of the region (foldLimits.ts) and a button that cancels. The window opens on the selection of the construct it was started on and FOLDS BY ITSELF:
// when it opens and whenever the region, the bases in it, the molecule, lonely pairs or the temperature change (rnaFoldAutoStart.ts); the result on show stays, dimmed, until the next one is there. The borders between its areas are dragged.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { ToolResultApi } from '../toolTypes'
import { useSequenceData } from '../../map/useMapData'
import { formatNumber } from '../../util/formatNumber'
import NumberInput from '../../ui/NumberInput'
import { segmentButtonClass } from '../../ui/segmentButton'
import { stepButton } from '../../ui/nextStep'
import SplitHandle, { useStoredShare } from '../../ui/SplitHandle'
import { CHROME_BG, CHROME_BORDER, CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { toolStickyBar } from '../toolWindowStyles'
import { RNA_FOLD_CANCELLED, startRnaFold, type RnaFoldRun } from './rnaFoldClient'
import type { RnaFoldingAnalysis, RnaFoldingOptions } from './rnaFoldAnalysis'
import { MAX_FOLD_LENGTH } from './foldLimits'
import { PROGRESS_AFTER_MS, autoFoldPlan, jobKeyOf, progressOf, type JobKey } from './rnaFoldAutoStart'
import { regionBases, regionName, regionVerdict, type FoldRegion } from './rnaFoldRegion'
import { DEFAULT_LONELY_PAIRS, DEFAULT_TEMPERATURE, MAX_TEMPERATURE, MIN_TEMPERATURE, noLonelyPairsOf, percentText, sameSettings, type FoldMoleculeChoice, type FoldSettings, type LonelyPairs } from './rnaFoldSettings'
import { dotPlotSvg, mountainPlotSvg, structureSvg, type ColourMode, type FigureSvg } from './rnaFoldSvg'
import { STRUCTURE_LABEL, structureText, type StructureKey } from './rnaFoldText'
import { copyFigureImage, saveFigure } from './rnaFoldExport'
import RnaFigure from './RnaFigure'

export interface RnaFoldPayload {
  /** The construct when the window was opened; the window follows the live construct and falls back to this one. */
  sequence: string
  circular: boolean
  docTitle: string
  editorName: string
  /** The region the window opens with (1-based, both included); null for the whole construct. */
  region: FoldRegion | null
}

const MOLECULES: { id: FoldMoleculeChoice; label: string; params: string }[] = [
  { id: 'rna', label: 'RNA', params: 'Turner 2004' },
  { id: 'dna', label: 'DNA', params: 'Mathews 2004' },
]

/** A fold that finished: what it was asked for, the bases it folded (a later edit of them makes it out of date) and its name. */
interface FoldDone {
  analysis: RnaFoldingAnalysis
  settings: FoldSettings
  bases: string
  length: number
  name: string
}

/** A fold that is running. */
interface FoldRunning {
  fraction: number
  startedAt: number
  length: number
  /** Whether isolated base pairs are excluded in this fold: a fold with them allowed takes longer, and the estimate in the progress line follows (foldLimits.ts). */
  noLonelyPairs: boolean
}

/** Why no fold is on its way and none is on show for the current settings: the user cancelled it, or it failed. */
type FoldNotice = { kind: 'cancelled' } | { kind: 'error'; message: string }

const DISPLAY_KEY = 'seqeditor.rnafold.display.v1'
interface DisplayOptions {
  colour: ColourMode
  letters: boolean
  numbers: boolean
}
const DEFAULT_DISPLAY: DisplayOptions = { colour: 'probability', letters: true, numbers: false }
function readDisplay(): DisplayOptions {
  try {
    const raw = globalThis.localStorage?.getItem(DISPLAY_KEY)
    const v = raw ? (JSON.parse(raw) as Partial<DisplayOptions>) : {}
    return {
      colour: v.colour === 'entropy' || v.colour === 'none' || v.colour === 'probability' ? v.colour : DEFAULT_DISPLAY.colour,
      letters: typeof v.letters === 'boolean' ? v.letters : DEFAULT_DISPLAY.letters,
      numbers: typeof v.numbers === 'boolean' ? v.numbers : DEFAULT_DISPLAY.numbers,
    }
  } catch {
    return DEFAULT_DISPLAY
  }
}

export default function RnaFoldView({ payload }: { payload: RnaFoldPayload; api?: ToolResultApi }) {
  const { docTitle, editorName } = payload
  const live = useSequenceData(editorName)
  const sequence = live?.sequence ?? payload.sequence
  const circular = live ? !!live.circular : payload.circular
  const length = sequence.length

  const [from, setFrom] = useState(payload.region?.from ?? 1)
  const [to, setTo] = useState(payload.region?.to ?? Math.max(1, payload.sequence.length))
  const [molecule, setMolecule] = useState<FoldMoleculeChoice>('rna')
  const [lonelyPairs, setLonelyPairs] = useState<LonelyPairs>(DEFAULT_LONELY_PAIRS)
  const [temperature, setTemperature] = useState(DEFAULT_TEMPERATURE)
  const [display, setDisplay] = useState<DisplayOptions>(readDisplay)
  // the fold that finished last stays on show (dimmed) while the next is waited for or runs
  const [result, setResult] = useState<FoldDone | null>(null)
  const [running, setRunning] = useState<FoldRunning | null>(null)
  const [notice, setNotice] = useState<FoldNotice | null>(null)
  const [slow, setSlow] = useState(false)
  const [message, setMessage] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const runRef = useRef<RnaFoldRun | null>(null)
  const slowTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastStarted = useRef<JobKey | null>(null)

  const changeDisplay = (next: Partial<DisplayOptions>) =>
    setDisplay((d) => {
      const v = { ...d, ...next }
      try {
        globalThis.localStorage?.setItem(DISPLAY_KEY, JSON.stringify(v))
      } catch {
        /* the choice then lasts for this window */
      }
      return v
    })

  // a window that closes in the middle of a calculation ends the worker
  useEffect(
    () => () => {
      runRef.current?.cancel()
      clearTimeout(slowTimer.current)
    },
    [],
  )
  const isRunning = !!running
  useEffect(() => {
    if (!isRunning) return
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [isRunning])

  const region: FoldRegion = { from, to }
  const verdict = regionVerdict(length, region, circular)
  const basesNow = verdict.allowed ? regionBases(sequence, region, circular) : ''
  const settingsNow: FoldSettings = { from, to, molecule, lonelyPairs, temperature }
  // the result on show answers what is asked now only if the settings AND the bases of the region are those it was folded for
  const stale = !!result && (!sameSettings(result.settings, settingsNow) || result.bases !== basesNow)
  const outOfDate = stale || !!running
  const showProgress = !!running && slow

  const fold = () => {
    if (!verdict.allowed) return
    const bases = basesNow
    const options: RnaFoldingOptions = { molecule, noLonelyPairs: noLonelyPairsOf(lonelyPairs), temperature }
    const settings = settingsNow
    const name = regionName(docTitle, region)
    lastStarted.current = jobKeyOf({ molecule, lonelyPairs, temperature, bases })
    // the run this one replaces ends at once; its promise settles as cancelled, which the handlers below ignore because it is no longer the current run
    runRef.current?.cancel()
    clearTimeout(slowTimer.current)
    setMessage('')
    setNotice(null)
    setSlow(false)
    setNow(Date.now())
    const run = startRnaFold({ sequence: bases, options }, (fraction) => setRunning((r) => (r ? { ...r, fraction } : r)))
    runRef.current = run
    setRunning({ fraction: 0, startedAt: Date.now(), length: bases.length, noLonelyPairs: noLonelyPairsOf(lonelyPairs) })
    slowTimer.current = setTimeout(() => setSlow(true), PROGRESS_AFTER_MS)
    run.result
      .then((analysis) => {
        if (runRef.current !== run) return
        runRef.current = null
        clearTimeout(slowTimer.current)
        setRunning(null)
        setSlow(false)
        setResult({ analysis, settings, bases, length: bases.length, name })
      })
      .catch((e: unknown) => {
        if (runRef.current !== run) return
        runRef.current = null
        clearTimeout(slowTimer.current)
        setRunning(null)
        setSlow(false)
        const text = e instanceof Error ? e.message : String(e)
        setNotice(text === RNA_FOLD_CANCELLED ? { kind: 'cancelled' } : { kind: 'error', message: text })
      })
  }
  const cancel = () => runRef.current?.cancel()

  // THE FOLD STARTS BY ITSELF: on opening, and whenever what is folded or how it is folded changes; the latest render's fold() is the one that runs
  const foldRef = useRef(fold)
  foldRef.current = fold
  const keyNow = jobKeyOf({ molecule, lonelyPairs, temperature, bases: basesNow })
  const opening = useRef(true)
  useEffect(() => {
    const plan = autoFoldPlan(lastStarted.current, keyNow, verdict.allowed, opening.current)
    opening.current = false
    if (!plan.fold) return
    const id = setTimeout(() => foldRef.current(), plan.delayMs)
    return () => clearTimeout(id)
  }, [keyNow.typed, keyNow.choice, verdict.allowed])

  const [mainShare, setMainShare] = useStoredShare('seqeditor.rnafold.split.main.v1', 0.68)
  const [structShare, setStructShare] = useStoredShare('seqeditor.rnafold.split.structures.v1', 0.5)
  const [plotShare, setPlotShare] = useStoredShare('seqeditor.rnafold.split.plots.v1', 0.5)
  const rowRef = useRef<HTMLDivElement>(null)
  const leftRef = useRef<HTMLDivElement>(null)
  const plotsRef = useRef<HTMLDivElement>(null)

  const done = result
  const figures = useMemo(() => {
    if (!done) return null
    const a = done.analysis
    const title = (key: StructureKey) => `${STRUCTURE_LABEL[key]} of ${done.name}`
    return {
      mfe: structureSvg(a, a.mfe, { ...display, title: title('mfe') }),
      centroid: structureSvg(a, a.centroid, { ...display, title: title('centroid') }),
    }
  }, [done, display])
  const plots = useMemo(() => (done ? { dot: dotPlotSvg(done.analysis), mountain: mountainPlotSvg(done.analysis) } : null), [done])

  const say = (text: string) => setMessage(text)
  const copyStructure = async (key: StructureKey) => {
    if (!done) return
    try {
      await navigator.clipboard.writeText(structureText(done.analysis, key, done.name))
      window.toastr?.success(`${STRUCTURE_LABEL[key]} copied.`, 'RNA folding')
    } catch {
      window.toastr?.warning('The clipboard is not available.', 'RNA folding')
    }
  }
  const copyImage = async (figure: FigureSvg) => {
    try {
      await copyFigureImage(figure.svg, figure.width, figure.height)
      window.toastr?.success('Image copied.', 'RNA folding')
    } catch (e) {
      window.toastr?.warning(`The image could not be copied: ${e instanceof Error ? e.message : String(e)}`, 'RNA folding')
    }
  }

  // after a cancel or a failure nothing starts a fold again until something changes: the one button of the window says what to do (blue, the next step)
  const restart = notice ? (
    <button type="button" className={stepButton(true)} onClick={fold} disabled={!verdict.allowed} data-rna-fold-button="">
      Fold region
    </button>
  ) : null

  return (
    <div style={rootStyle} data-rna-fold="">
      <div style={toolStickyBar(CHROME_BG)}>
        <div style={titleRowStyle}>
          <span style={{ fontWeight: 600 }}>{docTitle}</span>
          <span style={mutedStyle}>
            {formatNumber(length)} bp{circular ? ' · circular' : ' · linear'}
          </span>
        </div>
        <div style={settingsRowStyle}>
          <Field label="Region" dataTour="rna-region">
            <NumberInput className="bp3-input bp3-small" style={numberStyle} aria-label="Region start" value={from} min={1} max={Math.max(1, length)} onCommit={setFrom} data-rna-from="" />
            <span style={mutedStyle}>to</span>
            <NumberInput className="bp3-input bp3-small" style={numberStyle} aria-label="Region end" value={to} min={1} max={Math.max(1, length)} onCommit={setTo} data-rna-to="" />
          </Field>
          <Field label="Molecule" dataTour="rna-molecule">
            {MOLECULES.map((m) => (
              <button key={m.id} type="button" className={segmentButtonClass(molecule === m.id)} title={`${m.label}, ${m.params} parameters`} onClick={() => setMolecule(m.id)} data-rna-choice={`molecule-${m.id}`}>
                {m.label}
              </button>
            ))}
          </Field>
          <Field label="Lonely pairs" dataTour="rna-pairs">
            <button type="button" className={segmentButtonClass(lonelyPairs === 'excluded')} title="Isolated base pairs are not formed" onClick={() => setLonelyPairs('excluded')} data-rna-choice="lonely-excluded">
              Excluded
            </button>
            <button type="button" className={segmentButtonClass(lonelyPairs === 'allowed')} title="Isolated base pairs may form" onClick={() => setLonelyPairs('allowed')} data-rna-choice="lonely-allowed">
              Allowed
            </button>
          </Field>
          <Field label="Temperature" dataTour="rna-temperature">
            <NumberInput
              className="bp3-input bp3-small"
              style={{ ...numberStyle, width: 56 }}
              aria-label="Temperature in degrees Celsius"
              title={`The energy parameters are rescaled to this temperature, ${MIN_TEMPERATURE} to ${MAX_TEMPERATURE} °C`}
              integer={false}
              value={temperature}
              min={MIN_TEMPERATURE}
              max={MAX_TEMPERATURE}
              onCommit={setTemperature}
              data-rna-temperature=""
            />
            <span style={mutedStyle}>°C</span>
          </Field>
          <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
            {showProgress && done && running ? <ProgressLine run={running} now={now} onCancel={cancel} /> : null}
            {done ? restart : null}
          </span>
        </div>
        {!verdict.allowed && verdict.reason ? (
          <div style={noteStyle} data-rna-fold-note="">
            {verdict.reason}
          </div>
        ) : null}
        {notice?.kind === 'error' ? (
          <div style={noteStyle} role="alert" data-rna-fold-error="">
            {notice.message}
          </div>
        ) : null}
        {done ? <SummaryRow analysis={done.analysis} dimmed={outOfDate} /> : null}
      </div>

      {done && figures && plots ? (
        <div ref={rowRef} style={{ ...resultRowStyle, opacity: outOfDate ? 0.5 : 1 }} data-rna-result={outOfDate ? 'stale' : 'current'}>
          <div ref={leftRef} data-tour="rna-structures" style={{ ...columnStyle, flex: `0 0 calc(${mainShare * 100}% - 4.5px)`, flexDirection: 'row' }}>
            <div style={{ ...columnStyle, flex: `0 0 calc(${structShare * 100}% - 4.5px)` }}>
              <StructureCard
                which="mfe"
                analysis={done.analysis}
                figure={figures.mfe}
                blue={!outOfDate && !notice}
                onCopyStructure={() => void copyStructure('mfe')}
                onCopyImage={() => void copyImage(figures.mfe)}
                onSave={() => void saveFigure(figures.mfe.svg, figures.mfe.width, figures.mfe.height, `${STRUCTURE_LABEL.mfe} of ${done.name}`, say)}
              />
            </div>
            <SplitHandle direction="col" share={structShare} onShare={setStructShare} containerRef={leftRef} resetShare={0.5} label="the two structure drawings" />
            <div style={{ ...columnStyle, flex: '1 1 0' }}>
              <StructureCard
                which="centroid"
                analysis={done.analysis}
                figure={figures.centroid}
                blue={false}
                onCopyStructure={() => void copyStructure('centroid')}
                onCopyImage={() => void copyImage(figures.centroid)}
                onSave={() => void saveFigure(figures.centroid.svg, figures.centroid.width, figures.centroid.height, `${STRUCTURE_LABEL.centroid} of ${done.name}`, say)}
              />
            </div>
          </div>
          <SplitHandle direction="col" share={mainShare} onShare={setMainShare} containerRef={rowRef} resetShare={0.68} label="the structure drawings and the plots" />
          <div style={{ ...columnStyle, flex: '1 1 0' }}>
            <DisplayCard display={display} onChange={changeDisplay} entropyScale={done.analysis.entropyScale} />
            <div ref={plotsRef} data-tour="rna-plots" style={{ ...columnStyle, flex: '1 1 0', minHeight: 0 }}>
              <div style={{ ...columnStyle, flex: `0 0 calc(${plotShare * 100}% - 4.5px)`, minHeight: 0 }}>
                <PlotCard
                  title="Base-pair probabilities (dot plot)"
                  figure={plots.dot}
                  resetKey={done.analysis}
                  onCopyImage={() => void copyImage(plots.dot)}
                  onSave={() => void saveFigure(plots.dot.svg, plots.dot.width, plots.dot.height, `Dot plot of ${done.name}`, say)}
                />
              </div>
              <SplitHandle direction="row" share={plotShare} onShare={setPlotShare} containerRef={plotsRef} resetShare={0.5} label="the dot plot and the mountain plot" />
              <div style={{ ...columnStyle, flex: '1 1 0', minHeight: 0 }}>
                <PlotCard
                  title="Mountain plot"
                  figure={plots.mountain}
                  resetKey={done.analysis}
                  onCopyImage={() => void copyImage(plots.mountain)}
                  onSave={() => void saveFigure(plots.mountain.svg, plots.mountain.width, plots.mountain.height, `Mountain plot of ${done.name}`, say)}
                />
              </div>
            </div>
          </div>
        </div>
      ) : showProgress && running ? (
        <ProgressPanel run={running} now={now} onCancel={cancel} />
      ) : (
        <div style={{ ...emptyStyle, flexDirection: 'column', gap: 12 }} data-rna-fold-empty="">
          {notice?.kind === 'cancelled' ? (
            <>
              <span>The calculation was cancelled.</span>
              {restart}
            </>
          ) : notice?.kind === 'error' ? (
            restart
          ) : !verdict.allowed ? (
            <span>{verdict.length > MAX_FOLD_LENGTH ? 'Select a shorter region in the editor or change the start and end.' : 'Select a region in the editor or change the start and end.'}</span>
          ) : null}
        </div>
      )}
      {message ? (
        <div style={{ ...mutedStyle, padding: '2px 14px 12px' }} role="status" data-rna-fold-message="">
          {message}
        </div>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// the parts of the window
// ---------------------------------------------------------------------------------------------------------------------------------------------

function Field({ label, children, dataTour }: { label: string; children: ReactNode; dataTour?: string }) {
  return (
    <span style={fieldStyle} data-tour={dataTour}>
      <span style={mutedStyle}>{label}</span>
      {children}
    </span>
  )
}

/** The four figures the web server prints above its drawings. */
function SummaryRow({ analysis: a, dimmed }: { analysis: RnaFoldingAnalysis; dimmed: boolean }) {
  const items: { value: string; caption: string }[] = [
    { value: `${a.mfe.energy.toFixed(2)} kcal/mol`, caption: 'Minimum free energy' },
    { value: `${a.ensemble.energy.toFixed(2)} kcal/mol`, caption: 'Free energy of the ensemble' },
    { value: `${percentText(a.ensemble.mfeFrequency)} %`, caption: 'Frequency of the MFE structure in the ensemble' },
    { value: a.ensemble.diversity.toFixed(2), caption: 'Ensemble diversity' },
  ]
  return (
    <div style={{ ...summaryStyle, opacity: dimmed ? 0.5 : 1 }} data-rna-summary="">
      {items.map((it) => (
        <div key={it.caption}>
          <div style={{ fontSize: 17, fontWeight: 600 }}>{it.value}</div>
          <div style={mutedStyle}>{it.caption}</div>
        </div>
      ))}
    </div>
  )
}

/** What a running calculation says: the step, the share done and, for a long one, the time against the estimate. */
function progressText(run: FoldRunning, now: number): { headline: string; share: string; pct: number } {
  const p = progressOf(run.fraction, run.startedAt, now, run.length, run.noLonelyPairs)
  return {
    headline: `Folding ${formatNumber(run.length)} nt: ${p.step}`,
    share: `${p.pct} %${p.estimateS !== null ? ` · ${p.elapsedS} s of about ${p.estimateS} s` : ''}`,
    pct: p.pct,
  }
}

/** The progress in the middle of the window, where nothing is on show yet. */
function ProgressPanel({ run, now, onCancel }: { run: FoldRunning; now: number; onCancel: () => void }) {
  const p = progressText(run, now)
  return (
    <div style={{ ...emptyStyle, flexDirection: 'column', gap: 10 }} data-rna-fold-progress="">
      <div style={{ width: 'min(620px, 80%)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <span>{p.headline}</span>
          <span style={mutedStyle}>{p.share}</span>
        </div>
        <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.12)', marginTop: 6, overflow: 'hidden' }}>
          <div style={{ width: `${p.pct}%`, height: '100%', background: '#48aff0' }} />
        </div>
      </div>
      <button type="button" className={stepButton(false)} onClick={onCancel} data-rna-fold-cancel="">
        Cancel
      </button>
    </div>
  )
}

/** The progress in the row of the settings, where the previous result stays on show (dimmed) while the next is folded. */
function ProgressLine({ run, now, onCancel }: { run: FoldRunning; now: number; onCancel: () => void }) {
  const p = progressText(run, now)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }} data-rna-fold-progress="">
      <span style={mutedStyle}>
        {p.headline} · {p.share}
      </span>
      <span style={{ width: 90, height: 5, borderRadius: 3, background: 'rgba(255,255,255,0.12)', overflow: 'hidden', display: 'inline-block' }}>
        <span style={{ width: `${p.pct}%`, height: '100%', background: '#48aff0', display: 'block' }} />
      </span>
      <button type="button" className={stepButton(false)} onClick={onCancel} data-rna-fold-cancel="">
        Cancel
      </button>
    </span>
  )
}

function StructureCard({
  which,
  analysis: a,
  figure,
  blue,
  onCopyStructure,
  onCopyImage,
  onSave,
}: {
  which: StructureKey
  analysis: RnaFoldingAnalysis
  figure: FigureSvg
  /** The structure text is the next step: its button carries the blue of the main action. */
  blue: boolean
  onCopyStructure: () => void
  onCopyImage: () => void
  onSave: () => void
}) {
  const s = a[which]
  return (
    <div style={{ ...cardStyle, flex: 1, minHeight: 0 }} data-rna-structure={which}>
      <div style={cardHeadStyle}>
        <span style={cardTitleStyle}>{STRUCTURE_LABEL[which]}</span>
        <button type="button" className={stepButton(blue)} onClick={onCopyStructure}>
          Copy structure
        </button>
        <button type="button" className={stepButton(false)} onClick={onCopyImage}>
          Copy image
        </button>
        <button type="button" className={stepButton(false)} onClick={onSave}>
          Save image…
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <RnaFigure figure={figure} label={`${STRUCTURE_LABEL[which]} drawing`} interactive resetKey={a} fit="box" />
      </div>
      <div style={textBlockStyle}>
        <div data-rna-sequence="">{a.sequence}</div>
        <div data-rna-dot-bracket="">{s.dotBracket}</div>
        <div style={{ ...mutedStyle, fontFamily: 'system-ui, sans-serif' }} data-rna-energy="">
          {s.energy.toFixed(2)} kcal/mol
        </div>
      </div>
    </div>
  )
}

function PlotCard({ title, figure, resetKey, onCopyImage, onSave }: { title: string; figure: FigureSvg; resetKey: unknown; onCopyImage: () => void; onSave: () => void }) {
  return (
    <div style={{ ...cardStyle, flex: 1, minHeight: 0 }} data-rna-plot={title}>
      <div style={cardHeadStyle}>
        <span style={cardTitleStyle}>{title}</span>
        <button type="button" className={stepButton(false)} onClick={onCopyImage}>
          Copy image
        </button>
        <button type="button" className={stepButton(false)} onClick={onSave}>
          Save image…
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <RnaFigure figure={figure} label={title} resetKey={resetKey} fit="box" />
      </div>
    </div>
  )
}

function DisplayCard({ display, onChange, entropyScale }: { display: DisplayOptions; onChange: (next: Partial<DisplayOptions>) => void; entropyScale: number }) {
  const colours: { id: ColourMode; label: string }[] = [
    { id: 'probability', label: 'Base-pair probability' },
    { id: 'entropy', label: 'Positional entropy' },
    { id: 'none', label: 'None' },
  ]
  return (
    <div style={{ ...cardStyle, marginBottom: 9 }} data-rna-display="">
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 16px' }}>
        <Field label="Sequence">
          <button type="button" className={segmentButtonClass(display.letters)} onClick={() => onChange({ letters: true })} data-rna-choice="letters-plain">
            Plain
          </button>
          <button type="button" className={segmentButtonClass(!display.letters)} onClick={() => onChange({ letters: false })} data-rna-choice="letters-none">
            None
          </button>
        </Field>
        <Field label="Colour">
          {colours.map((c) => (
            <button key={c.id} type="button" className={segmentButtonClass(display.colour === c.id)} onClick={() => onChange({ colour: c.id })} data-rna-choice={`colour-${c.id}`}>
              {c.label}
            </button>
          ))}
        </Field>
        <Field label="Numbers">
          <button type="button" className={segmentButtonClass(!display.numbers)} onClick={() => onChange({ numbers: false })} data-rna-choice="numbers-off">
            Off
          </button>
          <button type="button" className={segmentButtonClass(display.numbers)} onClick={() => onChange({ numbers: true })} data-rna-choice="numbers-on">
            On
          </button>
        </Field>
      </div>
      {display.colour === 'probability' ? (
        <div style={mutedStyle}>Paired bases show the probability of being paired, unpaired bases the probability of being unpaired.</div>
      ) : display.colour === 'entropy' ? (
        <div style={mutedStyle}>Positional entropy of each base in bits, from 0 to {entropyScale.toFixed(1)}; well defined bases are yellow.</div>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// styles
// ---------------------------------------------------------------------------------------------------------------------------------------------

const SURFACE = '#161a21'
const rootStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'auto', background: CHROME_BG, color: CHROME_TEXT, font: '13px system-ui, sans-serif' }
const mutedStyle: CSSProperties = { color: CHROME_MUTED }
const titleRowStyle: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 10, padding: '10px 14px 4px' }
const settingsRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 18px', padding: '6px 14px 10px', borderBottom: `1px solid ${CHROME_BORDER}` }
const fieldStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6 }
const numberStyle: CSSProperties = { width: 64, textAlign: 'right' }
const noteStyle: CSSProperties = { margin: '8px 14px', padding: '8px 12px', border: '1px solid #8a6a1f', background: 'rgba(200,150,40,0.14)', color: '#e8c36a', borderRadius: 3 }
const summaryStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '6px 36px', padding: '10px 14px', borderBottom: `1px solid ${CHROME_BORDER}` }
const emptyStyle: CSSProperties = { flex: 1, minHeight: 260, display: 'flex', alignItems: 'center', justifyContent: 'center', ...mutedStyle }
const resultRowStyle: CSSProperties = { display: 'flex', alignItems: 'stretch', flex: '1 1 0', minHeight: 600, minWidth: 980, padding: 14 }
const columnStyle: CSSProperties = { display: 'flex', flexDirection: 'column', minWidth: 0 }
const cardStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', background: SURFACE, border: `1px solid ${CHROME_BORDER}`, borderRadius: 4, minWidth: 0 }
const cardHeadStyle: CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }
const cardTitleStyle: CSSProperties = { fontWeight: 600, marginRight: 6 }
const textBlockStyle: CSSProperties = { font: '12px Consolas, "Courier New", monospace', whiteSpace: 'pre', overflowX: 'auto', paddingBottom: 4 }
