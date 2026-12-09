// Issue #78 — the random sequence generator's window. Everything is live: change a number and the
// sequence below is the sequence you will get, because it IS the sequence (one call to the pure core,
// no separate "generate" state that could drift from the controls).
//
// The seed is a first-class, editable control rather than an implementation detail: it is what makes
// a generated control sequence reproducible from a lab notebook. "New seed" is the "give me another
// one" button.
//
// It is a workbench, not a per-document result (see randomTool.tsx: singleton, needsDoc false) — the
// state is a configuration, so a second window would only cost the user their settings.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import AvoidSitesPicker from '../codon/AvoidSitesPicker'
import NumberInput from '../../ui/NumberInput'
import {
  loadAvoidMotifs,
  saveAvoidMotifs,
  RANDOM_AVOID_MOTIFS_KEY,
  type AvoidMotif,
} from '../codon/avoidMotifs'
import { CHROME_BG } from '../../ui/chromeColors'
import { TOOL_BODY_PADDING, toolRoot, toolHeader, toolBody, toolMuted, toolStickyBar } from '../toolWindowStyles'
import type { ToolResultApi } from '../toolTypes'
import { formatBp } from '../../util/formatNumber'
import { opensAMap } from '../../ui/opensAMap'
import {
  DEFAULT_RANDOM_OPTIONS,
  MAX_RANDOM_BASES,
  generateRandomSequence,
  newSeed,
  toFasta,
} from './randomSequence'

export interface RandomSequencePayload {
  /** Nothing to carry: the tool does not read a document. Kept for the ToolDef payload contract. */
  seededFrom?: string
}

const SETTINGS_KEY = 'seqeditor.random.settings.v1'

interface Settings {
  length: number
  gcPercent: number
  maxHomopolymer: number
  minRepeat: number
}

function loadSettings(): Settings {
  const fallback: Settings = {
    length: DEFAULT_RANDOM_OPTIONS.length,
    gcPercent: DEFAULT_RANDOM_OPTIONS.gcPercent,
    maxHomopolymer: DEFAULT_RANDOM_OPTIONS.maxHomopolymer,
    minRepeat: DEFAULT_RANDOM_OPTIONS.minRepeat,
  }
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SETTINGS_KEY)
    if (!raw) return fallback
    const p = JSON.parse(raw) as Partial<Settings>
    // `Number(x) ?? fallback` would NEVER fall back — Number() returns NaN, not null, and NaN
    // survives `??` and then survives the clamp, so a corrupted entry would reach the generator as
    // NaN. Test explicitly for a finite number instead.
    const num = (v: unknown, lo: number, hi: number, dflt: number) => {
      const n = Number(v)
      return Number.isFinite(n) ? clamp(n, lo, hi) : dflt
    }
    return {
      length: num(p.length, 1, MAX_RANDOM_BASES, fallback.length),
      gcPercent: num(p.gcPercent, 0, 100, fallback.gcPercent),
      maxHomopolymer: num(p.maxHomopolymer, 0, 50, fallback.maxHomopolymer),
      minRepeat: num(p.minRepeat, 0, 100, fallback.minRepeat),
    }
  } catch {
    return fallback
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

export default function RandomSequenceView({ api }: { payload: RandomSequencePayload; api: ToolResultApi }) {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [avoid, setAvoid] = useState<AvoidMotif[]>(() =>
    loadAvoidMotifs(typeof localStorage === 'undefined' ? undefined : localStorage, RANDOM_AVOID_MOTIFS_KEY),
  )
  const [seed, setSeed] = useState<number>(() => newSeed())

  useEffect(() => {
    try {
      localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      /* private mode / quota — the tool still works for this session */
    }
  }, [settings])

  useEffect(() => {
    saveAvoidMotifs(avoid, typeof localStorage === 'undefined' ? undefined : localStorage, RANDOM_AVOID_MOTIFS_KEY)
  }, [avoid])

  const result = useMemo(
    () => generateRandomSequence({ ...settings, seed, avoid }),
    [settings, seed, avoid],
  )

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((s) => ({ ...s, [key]: value }))

  const name = `random_${result.sequence.length}bp_gc${Math.round(result.gcPercent)}_seed${seed}`

  return (
    <div style={toolRoot}>
      {/* The buttons that carry the result out stand beside the title, and every value is one row below it: approved 20.11.2026
          from the header proposals, the window had four rows of controls above the sequence. */}
      <div style={{ ...toolHeader, alignItems: 'center', flexWrap: 'wrap', rowGap: 6 }}>
        <strong>Random sequence</strong>
        <span style={toolMuted}>
          {formatBp(result.sequence.length)} · {result.gcPercent.toFixed(1)}% GC · seed {seed}
        </span>
        <button
          type="button"
          className={opensAMap('bp3-button bp3-small bp3-intent-primary')}
          data-tour="random-open"
          onClick={() => api.openFile(`${name}.fasta`, toFasta(name, result.sequence))}
          disabled={!result.sequence}
        >
          Open as new sequence
        </button>
        {/* R61 (UI prototype 28.11.2026): ONE blue, the next step, "Open as new sequence"; Copy is the other way out and keeps the
            normal look (before, both were blue). */}
        <button
          type="button"
          className="bp3-button bp3-small bp3-icon-clipboard"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(result.sequence)
              .then(() => window.toastr?.success('Sequence copied to clipboard.', 'Random sequence'))
              .catch(() => window.toastr?.warning('Clipboard not available.', 'Random sequence'))
          }}
          disabled={!result.sequence}
        >
          Copy bases
        </button>
        <span style={toolMuted}>
          {result.swaps > 0 && `${result.swaps} base swaps · `}
          Reproducible from length, GC content and seed
        </span>
      </div>

      <div style={{ ...toolBody, gap: 12 }}>
        {/* the settings stay at the top while a long sequence scrolls under them (30.11.2026, a project rule) */}
        <div style={{ ...controls, ...toolStickyBar(CHROME_BG, TOOL_BODY_PADDING) }} data-tour="random-settings">
          <label style={field}>
            <span style={lbl}>Length (bp)</span>
            <NumberInput
              min={1}
              max={MAX_RANDOM_BASES}
              value={settings.length}
              onCommit={(n) => set('length', n)}
              style={numInput}
            />
          </label>

          {/* Number only — the slider was removed 2026-07-28: GC is typed as a figure, and
              a slider cannot hit 62% without fighting it. */}
          <label style={field}>
            <span style={lbl}>GC content (%)</span>
            <NumberInput
              min={0}
              max={100}
              integer={false}
              value={settings.gcPercent}
              onCommit={(n) => set('gcPercent', n)}
              style={numInput}
            />
          </label>

          <label style={field}>
            <span style={lbl}>Seed</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Math.floor(Number(e.target.value)) >>> 0)}
                style={{ ...numInput, width: 110 }}
              />
              <button type="button" className="bp3-button bp3-small" onClick={() => setSeed(newSeed())}>
                New seed
              </button>
            </div>
          </label>

          <label style={field}>
            <span style={lbl}>Max. homopolymer run</span>
            <NumberInput
              min={0}
              max={50}
              value={settings.maxHomopolymer}
              onCommit={(n) => set('maxHomopolymer', n)}
              style={numInput}
              title="Longest allowed run of a single base (0 = no limit)"
            />
          </label>

          <label style={field}>
            <span style={lbl} title="Direct repeats of this length or longer are excluded (0 = no limit)">Min. repeat length (bp)</span>
            <NumberInput
              min={0}
              max={100}
              value={settings.minRepeat}
              onCommit={(n) => set('minRepeat', n)}
              style={numInput}
              title="Direct repeats of this length or longer are excluded (0 = no limit)"
            />
          </label>

          <AvoidSitesPicker
            value={avoid}
            onChange={setAvoid}
            label="Excluded sites"
            hint="Restriction enzymes or IUPAC motifs; both strands."
            inline
            dataTour="random-sites"
          />
        </div>

        {result.unresolved.length > 0 && (
          <div style={warn}>
            <strong>Constraints not met:</strong>{' '}
            {[...new Set(result.unresolved.map((v) => v.detail))].slice(0, 6).join(', ')}
            {result.unresolved.length > 6 ? ' …' : ''} ({result.unresolved.length})
          </div>
        )}

        <pre style={seqBox}>{result.sequence.replace(/(.{60})/g, '$1\n')}</pre>
      </div>
    </div>
  )
}

// one row: each label beside its field
const controls: CSSProperties = { display: 'flex', gap: 18, rowGap: 8, flexWrap: 'wrap', alignItems: 'center' }
const field: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6 }
const lbl: CSSProperties = { fontSize: 11, opacity: 0.6 }
const numInput: CSSProperties = {
  background: '#0e1116',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: 4,
  color: '#e8ecf2',
  font: '13px system-ui',
  padding: '4px 6px',
  width: 90,
}
const warn: CSSProperties = {
  background: 'rgba(232,163,61,0.12)',
  border: '1px solid rgba(232,163,61,0.4)',
  color: '#f0c987',
  borderRadius: 4,
  padding: '8px 10px',
  fontSize: 12.5,
  lineHeight: 1.4,
}
const seqBox: CSSProperties = {
  margin: 0,
  padding: 10,
  background: '#0d1014',
  border: '1px solid rgba(255,255,255,0.10)',
  borderRadius: 4,
  font: '12px ui-monospace, Menlo, Consolas, monospace',
  lineHeight: 1.5,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-all',
  maxHeight: 340,
  overflow: 'auto',
}
