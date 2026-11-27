// /?spike=alignviews — the alignment view on the real corpus, with the whole chain run live and
// held against SeqAligner's Python answer.
//
// HISTORY, because the deleted half is the point: on 2026-08-16 this page showed
// TWO candidates side by side — OVE's own AlignmentView and SeqAligner's ported panel — on the same
// real alignment, so one could be chosen. It was, in one look: OVE's view is out, the ported panel
// is what the feature gets. `OveAlignmentVariant.tsx` was deleted with that
// decision; it is in the git history, and `dev/harness/alignment-view-spike.cjs` now asserts the
// OPPOSITE of what it used to — that no OVE alignment DOM is present.
//
// What it is FOR now: the real tool needs a file dialog, which a harness cannot drive. This page
// runs the identical chain (parseReadFile → runAlignment in the worker → the ported panel) on
// fixtures, so the science and the view can be checked live in one command. The banner reports
// whether the browser computed exactly what the Python backend did.
import { useEffect, useMemo, useState } from 'react'
import { loadSpikeData, type SpikeData } from './spikeData'
import AlignmentPanel from '../../align/view/AlignmentPanel'
import { AlignmentStoreProvider } from '../../align/view/alignmentStore'
import type { Alignment, Sequence } from '../../align/view/types'
import { readRowsOf } from '../../align/view/alignmentRows'

const BAR_H = 40

export default function AlignmentSpikePage() {
  const [data, setData] = useState<SpikeData | null>(null)
  const [status, setStatus] = useState('loading…')
  const [failed, setFailed] = useState<string | null>(null)
  const [bodyH, setBodyH] = useState(window.innerHeight - BAR_H)

  useEffect(() => {
    const onResize = () => setBodyH(window.innerHeight - BAR_H)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    let cancelled = false
    loadSpikeData((m) => !cancelled && setStatus(m))
      .then((d) => {
        if (cancelled) return
        setData(d)
        setStatus(
          `${d.referenceName} ${d.reference.length} bp · ${d.reads.length} reads · ` +
            `${d.result.referenceAligned.length} alignment columns`,
        )
      })
      .catch((e) => !cancelled && setFailed(String(e)))
    return () => {
      cancelled = true
    }
  }, [])

  const store = useMemo(() => {
    if (!data) return null
    const alignment: Alignment = {
      id: 'alignment',
      label: `${data.referenceName} + ${data.reads.length} reads`,
      referenceAligned: data.result.referenceAligned,
      ref: {
        id: 'ref',
        name: data.referenceName,
        fileType: 'genbank',
        features: data.referenceFeatures,
        alignedSeq: data.result.referenceAligned,
      },
      queries: readRowsOf(data.result),
    }
    const sequences: Sequence[] = [
      {
        id: 'ref',
        name: data.referenceName,
        sequence: data.reference,
        fileType: 'genbank',
        quality: null,
        traceData: null,
        features: data.referenceFeatures,
      },
      ...data.reads.map((rd) => ({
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
  }, [data])

  const agreement = data?.agreement

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#0b0d16' }}>
      <div
        style={{
          height: BAR_H,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '0 14px',
          borderBottom: '1px solid #1e293b',
          background: '#11131f',
        }}
      >
        <span style={{ color: '#e2e8f0', fontSize: 13, fontWeight: 600 }}>Alignment view (fixtures)</span>
        <span style={{ color: failed ? '#f87171' : '#64748b', fontSize: 11 }}>{failed ?? status}</span>
        {agreement && (
          <span
            style={{
              fontSize: 11,
              padding: '2px 8px',
              borderRadius: 4,
              background: agreement.ok ? 'rgba(34,197,94,0.16)' : 'rgba(239,68,68,0.16)',
              color: agreement.ok ? '#4ade80' : '#f87171',
            }}
          >
            {agreement.ok
              ? `matches the Python backend on all ${agreement.checked} checks`
              : `DIFFERS from the Python backend: ${agreement.differences.slice(0, 2).join(' · ')}`}
          </span>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {!store ? (
          <div style={{ color: '#64748b', padding: 24, fontSize: 13 }}>
            {failed ? `Could not load the fixtures: ${failed}` : status}
          </div>
        ) : (
          <AlignmentStoreProvider value={store}>
            <div style={{ height: bodyH }}>
              <AlignmentPanel />
            </div>
          </AlignmentStoreProvider>
        )}
      </div>
    </div>
  )
}
