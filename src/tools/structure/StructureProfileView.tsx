// issue #217 — the Local structure window: the minimum free energy of the secondary structure of a sliding window along the
// construct, with the construct's features on the same x-axis underneath (the shared ../profile/WindowProfileChart.tsx of the GC
// profile). The fold runs in a worker (useWindowFold); the energy model is ViennaRNA's default model, reproduced and checked
// window by window against ViennaRNA (windowFold.ts / windowFold.test.ts).
import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ToolResultApi } from '../toolTypes'
import { EditorNameContext } from '../../editor/editorNameContext'
import { useSequenceData } from '../../map/useMapData'
import { useElementSize } from '../../map/useElementSize'
import { formatNumber } from '../../util/formatNumber'
import WindowProfileChart, { PROFILE_ACCENT, PROFILE_SURFACE, profilePlotWidth } from '../profile/WindowProfileChart'
import { nearestBand, windowRangeAt, type ProfileBand } from '../profile/windowSeries'
import { DEFAULT_STRUCTURE_WINDOW, STRUCTURE_WINDOW_SIZES, structureAxis, structureProfile } from './structureProfile'
import { useWindowFold } from './useWindowFold'
import type { WindowFoldJob } from './windowFoldWorker'
import type { FoldMolecule } from './windowFold'
// R61: the chosen molecule and window are pressed, not blue (the profile shows its result at once).
import { segmentButtonClass } from '../../ui/segmentButton'
import { toolStickyBar } from '../toolWindowStyles'

export interface StructurePayload {
  sequence: string
  circular: boolean
  docTitle: string
  /** The window the profile was taken from: the feature track reads it live, and a click selects there. */
  editorName: string
}

const MOLECULES: { id: FoldMolecule; label: string; params: string }[] = [
  { id: 'rna', label: 'RNA', params: 'Turner 2004' },
  { id: 'dna', label: 'DNA', params: 'Mathews 2004' },
]

export default function StructureProfileView({ payload, api }: { payload: StructurePayload; api: ToolResultApi }) {
  return (
    <EditorNameContext.Provider value={payload.editorName}>
      <StructureProfileBody payload={payload} api={api} />
    </EditorNameContext.Provider>
  )
}

function StructureProfileBody({ payload, api }: { payload: StructurePayload; api: ToolResultApi }) {
  const { docTitle, editorName } = payload
  // The plot follows the LIVE construct (as the GC profile does): curve, feature track and click-to-select share one state.
  const live = useSequenceData(editorName)
  const sequence = live?.sequence ?? payload.sequence
  const circular = live ? !!live.circular : payload.circular
  const [window_, setWindow] = useState<number>(DEFAULT_STRUCTURE_WINDOW)
  const [molecule, setMolecule] = useState<FoldMolecule>('rna')
  const [readout, setReadout] = useState<ProfileBand | null>(null)
  const [box, size] = useElementSize<HTMLDivElement>()

  const len = sequence.length
  const width = Math.max(320, Math.round(size.width || 900))
  const columns = Math.max(1, Math.round(profilePlotWidth(width)))

  const job = useMemo<WindowFoldJob | null>(() => (len ? { sequence, window: window_, molecule, circular } : null), [sequence, window_, molecule, circular, len])
  const { result, progress } = useWindowFold(job)
  const profile = useMemo(() => (result ? structureProfile(result.energies, result.window, len, columns) : null), [result, len, columns])
  const axis = useMemo(() => structureAxis(profile?.lowest?.value ?? null), [profile])

  const jumpTo = (position: number) => {
    if (!profile) return
    const { start, end } = windowRangeAt(position, profile.window, len, circular)
    api.selectRange(editorName, start, end)
  }
  const kcal = (e: number | null | undefined) => (e == null ? '-' : `${e.toFixed(1)} kcal/mol`)
  const chosen = MOLECULES.find((m) => m.id === molecule)!

  return (
    <div ref={box} style={wrapStyle}>
      {/* the title with the molecule and window choice and the figures stay in view when the window is too small for the chart (30.11.2026) */}
      <div style={toolStickyBar(PROFILE_SURFACE)}>
      <div style={headerStyle}>
        <span style={{ fontWeight: 600 }}>{docTitle}</span>
        <span style={mutedStyle}>
          {formatNumber(len)} bp{circular ? ' · circular' : ' · linear'}
        </span>
        <span data-tour="structure-molecule" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span>Molecule</span>
          {MOLECULES.map((m) => (
            <button key={m.id} type="button" className={segmentButtonClass(molecule === m.id)} title={`${m.label}, ${m.params} parameters`} onClick={() => setMolecule(m.id)}>
              {m.label}
            </button>
          ))}
        </span>
        <span data-tour="structure-window" style={{ marginLeft: 12, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span>Window (nt)</span>
          {STRUCTURE_WINDOW_SIZES.map((w) => (
            <button key={w} type="button" className={segmentButtonClass(window_ === w)} title={`${w} nt window`} onClick={() => setWindow(w)}>
              {w}
            </button>
          ))}
        </span>
      </div>

      <div style={statsStyle}>
        <span data-tour="structure-stats" style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
          <span>
            Mean <strong style={{ color: PROFILE_ACCENT }}>{kcal(profile?.mean)}</strong>
          </span>
          <button type="button" style={linkStyle} disabled={!profile?.lowest} onClick={() => profile?.lowest && jumpTo(profile.lowest.position)}>
            Lowest {kcal(profile?.lowest?.value)} at {profile?.lowest ? formatNumber(profile.lowest.position) : '-'}
          </button>
        </span>
        <span style={{ marginLeft: 'auto', ...mutedStyle }}>
          {!profile
            ? `Folding windows: ${Math.round(progress * 100)} %`
            : readout
              ? `${formatNumber(readout.position)} bp · ${kcal(readout.mean)}${readout.max - readout.min > 0.05 ? ` (${readout.min.toFixed(1)} to ${readout.max.toFixed(1)})` : ''}`
              : 'Click to select the window'}
        </span>
      </div>
      </div>

      <div style={{ opacity: profile ? 1 : 0.35 }}>
        <WindowProfileChart
          className="structure-profile-chart"
          dataTour="structure-plot"
          editorName={editorName}
          len={len}
          width={width}
          bands={profile?.bands ?? []}
          yTop={axis.yTop}
          yBottom={axis.yBottom}
          ticks={axis.ticks}
          reference={profile?.mean ?? null}
          readout={readout}
          onHover={(position) => setReadout(position == null || !profile ? null : nearestBand(profile.bands, position))}
          onPick={jumpTo}
        />
      </div>

      <div style={{ ...mutedStyle, padding: '6px 12px 10px' }}>
        Minimum free energy of the secondary structure of each {result?.window ?? window_} nt window{circular ? ', continued across the origin' : ''} ({chosen.label}, {chosen.params} parameters, 37 °C); lower values indicate stronger local structure. Amber line: mean of all windows.
      </div>
    </div>
  )
}

const wrapStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'auto', color: '#e8ecf2', font: '13px system-ui, sans-serif', background: PROFILE_SURFACE }
const headerStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px 6px' }
const statsStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 14, padding: '0 12px 8px' }
const mutedStyle: CSSProperties = { color: 'rgba(255,255,255,0.55)' }
const linkStyle: CSSProperties = { background: 'none', border: 'none', padding: 0, color: PROFILE_ACCENT, cursor: 'pointer', font: 'inherit', textDecoration: 'underline dotted' }
