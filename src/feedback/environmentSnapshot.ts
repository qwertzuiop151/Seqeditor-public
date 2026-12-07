// THE MACHINE, for the environment block of an issue report (issue #234).
//
// "The badge does not always go along with the pointer" showed on one PC and not on another, and a description of a fault
// cannot say what is different about the PC. So a report carries the machine: what the main process knows (graphics path,
// displays and refresh rates, remote desktop, power, memory; `electron/environmentSnapshot.cjs`), what the page knows
// (pixel ratio, window size, processors, heap) and what the page MEASURES at that moment: how evenly it gets frames while
// nothing is happening (a machine that cannot hold 60 frames per second idle has no room for a drag).
// Everything is read when a report is OPENED, so the Send button never waits for it.
import { percentile } from '../map/dragWatch'

export interface IdleFrames {
  frames: number
  medianMs: number
  p95Ms: number
  maxMs: number
}

export interface EnvironmentSnapshot {
  /** What the main process reported; null outside Electron or when the bridge is missing. */
  main: Record<string, unknown> | null
  page: {
    pixelRatio: number
    innerSize: string
    screenSize: string
    processors: number | null
    deviceMemoryGB: number | null
    heapMB: number | null
    appRunningMin: number
    focused: boolean
    idleFrames: IdleFrames | null
  }
}

/** Frame times with nothing going on: `ms` of `requestAnimationFrame`. Null when the page does not get frames (hidden, no rAF). */
export function idleFrameProbe(ms = 800): Promise<IdleFrames | null> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') return resolve(null)
    const stamps: number[] = []
    const t0 = performance.now()
    const guard = setTimeout(() => resolve(null), ms + 1500)
    const tick = (ts: number) => {
      stamps.push(ts)
      if (performance.now() - t0 < ms) return void requestAnimationFrame(tick)
      clearTimeout(guard)
      const gaps: number[] = []
      for (let i = 1; i < stamps.length; i++) gaps.push(stamps[i] - stamps[i - 1])
      if (!gaps.length) return resolve(null)
      resolve({ frames: stamps.length, medianMs: Math.round(percentile(gaps, 0.5) * 10) / 10, p95Ms: Math.round(percentile(gaps, 0.95) * 10) / 10, maxMs: Math.round(Math.max(...gaps) * 10) / 10 })
    }
    requestAnimationFrame(tick)
  })
}

/** Reads the machine now. Never rejects: a part that cannot be read is null. */
export async function collectEnvironmentSnapshot(): Promise<EnvironmentSnapshot> {
  const nb = typeof window === 'undefined' ? undefined : (window as unknown as { seqEditorNative?: { environment?: () => Promise<Record<string, unknown>> } }).seqEditorNative
  let main: Record<string, unknown> | null = null
  try {
    main = nb?.environment ? await nb.environment() : null
  } catch {
    main = null
  }
  const perf = performance as unknown as { memory?: { usedJSHeapSize?: number } }
  const nav = navigator as unknown as { deviceMemory?: number }
  return {
    main,
    page: {
      pixelRatio: window.devicePixelRatio || 1,
      innerSize: `${window.innerWidth}x${window.innerHeight}`,
      screenSize: `${screen.width}x${screen.height}`,
      processors: navigator.hardwareConcurrency || null,
      deviceMemoryGB: nav.deviceMemory ?? null,
      heapMB: perf.memory?.usedJSHeapSize ? Math.round(perf.memory.usedJSHeapSize / 1048576) : null,
      appRunningMin: Math.round(performance.now() / 6000) / 10,
      focused: typeof document !== 'undefined' && document.hasFocus(),
      idleFrames: await idleFrameProbe(),
    },
  }
}

const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** PURE: what is notable about the machine, in words; empty when nothing is. */
export function environmentNotes(s: EnvironmentSnapshot): string[] {
  const notes: string[] = []
  const main = s.main
  const graphics = asRecord(main?.graphics)
  if (graphics) {
    const compositing = String(graphics.gpu_compositing ?? '')
    if (compositing && compositing !== 'enabled') notes.push(`graphics: gpu_compositing is "${compositing}" (not hardware accelerated)`)
    const raster = String(graphics.rasterization ?? '')
    if (raster && raster !== 'enabled') notes.push(`graphics: rasterization is "${raster}"`)
  }
  const session = asRecord(main?.session)
  const sessionName = String(session?.name ?? '')
  if (/^rdp/i.test(sessionName) || session?.client) notes.push(`remote desktop session (${sessionName || 'client name set'})`)
  if (main?.onBattery === true) notes.push('running on battery power')
  const displays = Array.isArray(main?.displays) ? (main?.displays as Record<string, unknown>[]) : []
  if (displays.length > 1) notes.push(`${displays.length} displays`)
  const slow = displays.filter((d) => Number(d.refreshHz) > 0 && Number(d.refreshHz) < 50)
  if (slow.length) notes.push(`a display refreshes at ${slow.map((d) => d.refreshHz).join(', ')} Hz`)
  const mixed = new Set(displays.map((d) => d.scaleFactor))
  if (mixed.size > 1) notes.push(`displays with different scale factors (${[...mixed].join(', ')})`)
  const idle = s.page.idleFrames
  if (idle && idle.p95Ms > 25) notes.push(`idle frames are uneven: p95 ${idle.p95Ms} ms, longest ${idle.maxMs} ms`)
  if (!idle) notes.push('the page received no animation frames while this was measured')
  return notes
}

/** PURE: the block that goes into an issue: a sentence for outside the fold and the full account for inside. */
export function formatEnvironment(s: EnvironmentSnapshot): { summary: string; log: string } {
  const notes = environmentNotes(s)
  const idle = s.page.idleFrames
  const first = s.main
    ? `Machine read at report time: ${notes.length ? notes.join('; ') : 'nothing unusual in graphics, session, power or display'}.`
    : 'The main process gave no machine information (not running in the desktop app).'
  const frames = idle ? ` Idle frames: median ${idle.medianMs} ms, p95 ${idle.p95Ms} ms, longest ${idle.maxMs} ms (${idle.frames} frames).` : ''
  return { summary: first + frames, log: JSON.stringify(s, null, 1) }
}
