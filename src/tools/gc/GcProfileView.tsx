// issue #50 — the GC profile window: local GC content along the construct, sliding-window, SnapGene-style,
// with the construct's FEATURES drawn on the same x-axis underneath (user request 2026-07-25) so a
// GC-rich or GC-poor stretch can be read off against the feature it belongs to.
//
// The maths is in gcProfile.ts (pure, tested); the chart and the feature track are the shared
// ../profile/WindowProfileChart.tsx (also used by the Local structure profile); this is the header,
// the figures and the controls.
import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ToolResultApi } from '../toolTypes'
import { gcProfile, nearestBand as nearestBandOf, windowRangeAt, GC_WINDOW_SIZES, DEFAULT_GC_WINDOW, type GcBand } from './gcProfile'
import { EditorNameContext } from '../../editor/editorNameContext'
import { useSequenceData } from '../../map/useMapData'
import { useElementSize } from '../../map/useElementSize'
import { formatNumber } from '../../util/formatNumber'
import WindowProfileChart, { PROFILE_ACCENT, PROFILE_SURFACE, profilePlotWidth } from '../profile/WindowProfileChart'
// R61: the chosen window size is pressed, not blue (the profile has no required button; it shows its result at once).
import { segmentButtonClass } from '../../ui/segmentButton'
import { toolStickyBar } from '../toolWindowStyles'

export interface GcPayload {
  sequence: string
  circular: boolean
  docTitle: string
  /** The window the profile was taken from — the feature track reads it live, and clicking
   *  either the plot or a feature selects there. */
  editorName: string
}

const ACCENT = PROFILE_ACCENT
const GC_TICKS = [0, 0.25, 0.5, 0.75, 1].map((g) => ({ value: g, label: `${Math.round(g * 100)}%`, dashed: g === 0.5 }))

export default function GcProfileView({ payload, api }: { payload: GcPayload; api: ToolResultApi }) {
  // The whole view runs inside the SOURCE window's editor context, so the shared map hooks read
  // that construct's live annotations and the shared click handler selects in it.
  return (
    <EditorNameContext.Provider value={payload.editorName}>
      <GcProfileBody payload={payload} api={api} />
    </EditorNameContext.Provider>
  )
}

function GcProfileBody({ payload, api }: { payload: GcPayload; api: ToolResultApi }) {
  const { docTitle, editorName } = payload
  // The plot follows the LIVE construct, like the feature track and the click-to-select below: with the bases frozen at launch an edit
  // in the source window left the curve on old coordinates under features on new ones, and a click selected bases the plotted value
  // was not computed from (whole-app review, tools-misc-electron-main-scripts-07). The launch copy is used only once the source
  // window is gone.
  const live = useSequenceData(editorName)
  const sequence = live?.sequence ?? payload.sequence
  const circular = live ? !!live.circular : payload.circular
  const [window_, setWindow] = useState<number>(DEFAULT_GC_WINDOW)
  const [readout, setReadout] = useState<GcBand | null>(null)
  const [box, size] = useElementSize<HTMLDivElement>()

  const len = sequence.length
  const width = Math.max(320, Math.round(size.width || 900))
  const plotW = profilePlotWidth(width)

  // EVERY window position is evaluated and then aggregated per pixel column (min/mean/max) — see
  // gcProfile.ts. Sampling one window per pixel instead would round away exactly what a small
  // window is for: a 20 nt dip would vanish between two sample points, and switching 20 vs 50 would
  // barely change the picture (user, 2026-07-25).
  const columns = Math.max(1, Math.round(plotW))
  const profile = useMemo(() => gcProfile(sequence, window_, { circular, columns }), [sequence, window_, circular, columns])

  const nearestBand = (position: number): GcBand | null => nearestBandOf(profile.bands, position)

  const jumpTo = (position: number) => {
    const { start, end } = windowRangeAt(position, profile.window, len, circular)
    api.selectRange(editorName, start, end)
  }

  const pct = (gc: number | null | undefined) => (gc == null ? '-' : `${(gc * 100).toFixed(1)}%`)

  return (
    <div ref={box} style={wrapStyle}>
      {/* the title with the window sizes and the figures stay in view when the window is too small for the chart (30.11.2026) */}
      <div style={toolStickyBar(PROFILE_SURFACE)}>
      <div style={headerStyle}>
        <span style={{ fontWeight: 600 }}>{docTitle}</span>
        <span style={mutedStyle}>
          {formatNumber(len)} bp{circular ? ' · circular' : ' · linear'}
        </span>
        <span data-tour="gc-window" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span>Window (nt)</span>
          {GC_WINDOW_SIZES.map((w) => (
            <button
              key={w}
              type="button"
              className={segmentButtonClass(window_ === w)}
              title={`${w} nt window`}
              onClick={() => setWindow(w)}
            >
              {w}
            </button>
          ))}
        </span>
      </div>

      <div style={statsStyle}>
        <span data-tour="gc-stats" style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
          <span>
            Whole construct <strong style={{ color: ACCENT }}>{pct(profile.overall)}</strong>
          </span>
          <button type="button" style={linkStyle} disabled={!profile.min} onClick={() => profile.min && jumpTo(profile.min.position)}>
            Min. {pct(profile.min?.gc)} at {profile.min ? formatNumber(profile.min.position) : '-'}
          </button>
          <button type="button" style={linkStyle} disabled={!profile.max} onClick={() => profile.max && jumpTo(profile.max.position)}>
            Max. {pct(profile.max?.gc)} at {profile.max ? formatNumber(profile.max.position) : '-'}
          </button>
        </span>
        <span style={{ marginLeft: 'auto', ...mutedStyle }}>
          {readout
            ? `${formatNumber(readout.position)} bp · ${pct(readout.mean)}${readout.max - readout.min > 0.001 ? ` (${pct(readout.min)}-${pct(readout.max)})` : ''}`
            : 'Click to select the window'}
        </span>
      </div>
      </div>

      <WindowProfileChart
        className="gc-profile-chart"
        dataTour="gc-plot"
        editorName={editorName}
        len={len}
        width={width}
        bands={profile.bands}
        yTop={1}
        yBottom={0}
        ticks={GC_TICKS}
        reference={profile.overall}
        readout={readout}
        onHover={(position) => setReadout(position == null ? null : nearestBand(position))}
        onPick={jumpTo}
      />

      <div style={{ ...mutedStyle, padding: '6px 12px 10px' }}>
        GC content, {profile.window} nt window{circular ? ', continued across the origin' : ''}. Amber line: whole construct.
      </div>
    </div>
  )
}

const wrapStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'auto', color: '#e8ecf2', font: '13px system-ui, sans-serif', background: PROFILE_SURFACE }
const headerStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px 6px' }
const statsStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 14, padding: '0 12px 8px' }
const mutedStyle: CSSProperties = { color: 'rgba(255,255,255,0.55)' }
const linkStyle: CSSProperties = { background: 'none', border: 'none', padding: 0, color: ACCENT, cursor: 'pointer', font: 'inherit', textDecoration: 'underline dotted' }
