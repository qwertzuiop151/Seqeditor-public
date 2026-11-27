import React, { forwardRef } from 'react'
import type { Feature } from './types'
import { isPrimer } from './feature-utils'

const FeatureTooltip = forwardRef<HTMLDivElement, { feat: Feature; clientX: number; clientY: number }>(
  ({ feat, clientX, clientY }, ref) => {
    const primer = isPrimer(feat)
    const strand = feat.strand === 1 ? 'forward' : feat.strand === -1 ? 'reverse' : '-'
    const length = feat.end - feat.start + 1

    const flipLeft = clientX > window.innerWidth - 250
    const style: React.CSSProperties = {
      position: 'fixed',
      top: clientY - 8,
      left: flipLeft ? clientX - 14 : clientX + 14,
      transform: flipLeft ? 'translate(-100%, -100%)' : 'translateY(-100%)',
      zIndex: 50,
      pointerEvents: 'none',
    }

    return (
      <div ref={ref} style={style}
        className="bg-[#1e2235] border border-slate-700 rounded-lg shadow-xl px-3 py-2 text-xs text-slate-200 min-w-[160px]"
      >
        <div className="flex items-center gap-1.5 mb-1">
          {primer && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-900/60 text-orange-300 font-medium shrink-0">
              Primer
            </span>
          )}
          <span className="font-semibold text-sm text-white truncate max-w-[220px]">{feat.label}</span>
        </div>
        <div className="flex flex-col gap-0.5 text-slate-400">
          {!primer && <span><span className="text-slate-500">Type: </span>{feat.type}</span>}
          <span><span className="text-slate-500">Position: </span>{feat.start}-{feat.end} ({length} bp)</span>
          <span><span className="text-slate-500">Strand: </span>{strand}</span>
        </div>
      </div>
    )
  }
)

export default FeatureTooltip
