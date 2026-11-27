// GC profile: the hover readout names the band under the cursor, a click near the origin of a circular construct selects the
// wrapped window that was plotted, the plot follows the live construct, and the module says what it acts on
// (review findings tools-misc-electron-main-scripts-07, -09, -13, -14).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { gcFraction, gcProfile, nearestBand, windowRangeAt } from './gcProfile'

const basesOf = (seq: string, r: { start: number; end: number }) =>
  r.start <= r.end ? seq.slice(r.start, r.end + 1) : seq.slice(r.start) + seq.slice(0, r.end + 1)

describe('hover readout on a linear construct', () => {
  it('picks the band nearest to the cursor, not one far to its left', () => {
    let s = 1
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
    const seq = Array.from({ length: 1000 }, () => 'ACGT'[Math.floor(rnd() * 4)]).join('')
    const p = gcProfile(seq, 200, { circular: false, columns: 840 })
    const b = nearestBand(p.bands, 900)!
    expect(Math.abs(b.position - 900)).toBeLessThanOrEqual(2)
    expect(nearestBand(p.bands, 1)!.position).toBe(p.bands[0].position)
    expect(nearestBand(p.bands, 1000)!.position).toBe(p.bands[p.bands.length - 1].position)
    expect(nearestBand([], 5)).toBeNull()
  })
})

describe('click near the origin of a circular construct', () => {
  it('selects the wrapped window whose GC value was plotted', () => {
    const seq = 'A'.repeat(12) + 'GC'.repeat(500) + 'A'.repeat(13) // 1,025 bp
    const p = gcProfile(seq, 25, { circular: true, columns: 2000 })
    expect(p.min!.gc).toBe(0)
    const r = windowRangeAt(p.min!.position, p.window, seq.length, true)
    expect(r.start).toBeGreaterThan(r.end) // origin-spanning
    expect(basesOf(seq, r)).toHaveLength(25)
    expect(gcFraction(basesOf(seq, r))).toBe(0)
  })

  it('every circular position maps to the window the profile computed it from', () => {
    const seq = 'ACGGTTTACCCAGTAGGCAT'.repeat(7) // 140 bp
    const w = 25
    const half = Math.floor(w / 2)
    for (let start = 0; start < seq.length; start++) {
      const centre = ((start + half) % seq.length) + 1
      expect(windowRangeAt(centre, w, seq.length, true)).toEqual({ start, end: (start + w - 1) % seq.length })
    }
  })

  it('linear stays clamped inside the molecule (control)', () => {
    expect(windowRangeAt(1, 20, 30)).toEqual({ start: 0, end: 19 })
    expect(windowRangeAt(30, 20, 30, false)).toEqual({ start: 10, end: 29 })
  })
})

describe('GC profile window wiring', () => {
  const view = readFileSync(new URL('./GcProfileView.tsx', import.meta.url), 'utf8')
  it('reads the live sequence of the source window, the launch copy only as fallback', () => {
    expect(view).toMatch(/const live = useSequenceData\(editorName\)/)
    expect(view).toMatch(/const sequence = live\?\.sequence \?\? payload\.sequence/)
  })
  it('passes the topology to windowRangeAt and uses the shared nearestBand', () => {
    expect(view).toContain('windowRangeAt(position, profile.window, len, circular)')
    expect(view).toContain('nearestBandOf(profile.bands, position)')
  })
  it('declares the input it really uses: the whole construct', () => {
    const tool = readFileSync(new URL('./gcTool.tsx', import.meta.url), 'utf8')
    expect(tool).toContain("needs: { target: 'a construct', gate: 'construct' }")
  })
})
