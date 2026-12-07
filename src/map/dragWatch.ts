// WHAT THE POINTER AND THE MACHINE DID DURING A SELECTION DRAG (issue #234), kept for the next report.
//
// The length badge beside the pointer (SelectionDragTooltip) was reported as "not always going along with the pointer" on one
// machine, and it could not be reproduced on another: synthetic drags over a 4 kb plasmid, a 480 kb genome and the reported
// 428 kb construct all kept the badge within one frame of the pointer. A fault that depends on the machine cannot be found
// from a description of it, so the app records what it saw, as the dialog watch and the error log next door do, and every
// report carries it (issue reports: `feedback/feedback.ts`).
//
// Per drag it keeps the numbers that separate the possible causes:
//   - the pointer: how many events arrived, how often (a remote desktop or a worn-out mouse reports few), the longest gap;
//   - the page: how long an event waited before the page handled it (`now - event.timeStamp`: the main thread was busy),
//     the frame times while dragging, long tasks (> 50 ms) from the browser's own observer;
//   - the badge: how many frames showed it, how many frames lacked it AFTER the selection had changed, the longest time
//     from a pointer event to the commit that moved the badge;
//   - the end: released, cancelled by the browser, or the window lost the focus (each makes the badge vanish mid-drag);
//   - what a drag started on (which map, how long the construct is) and the pixel ratio.
// Measurements are labelled, never filtered: the report lists the last drags with their numbers and names
// a concern next to the numbers that crossed a threshold.
import { readJSON, writeJSON } from '../util/localStore'

export type DragMap = 'sequence' | 'circular' | 'linear' | 'other'
export type DragEnd = 'pointerup' | 'pointercancel' | 'blur' | 'unmounted'

/** What one drag left behind, before it is summarised. Times are `performance.now()` milliseconds. */
export interface DragRaw {
  startedAt: string
  map: DragMap
  seqLen: number
  dpr: number
  t0: number
  t1: number
  /** The moment the page handled each pointer event. */
  moveTimes: number[]
  /** How long each event waited for the page: handling time minus the event's own time stamp. */
  inputDelays: number[]
  /** `requestAnimationFrame` time stamps while the drag lasted. */
  frameTimes: number[]
  longTasks: { start: number; duration: number }[]
  badgeShown: number
  /** Commits after the selection had changed in which the badge was NOT there. */
  badgeMissing: number
  /** The longest time from a pointer event to the commit that drew the badge. */
  badgeLagMax: number
  /** Pointer events that lay outside the window. */
  outside: number
  /** Pointer events during the drag that said no button was held. */
  noButton: number
  changed: boolean
  end: DragEnd
}

export interface DragSummary {
  at: string
  map: DragMap
  seqLen: number
  dpr: number
  ms: number
  moves: number
  hz: number
  gapMaxMs: number
  delayP95Ms: number
  delayMaxMs: number
  frames: number
  frameMaxMs: number
  slowFrames: number
  longTasks: number
  longTaskMaxMs: number
  badgeShown: number
  badgeMissing: number
  badgeLagMaxMs: number
  outside: number
  noButton: number
  changed: boolean
  end: DragEnd
}

/** A pointer event that waited longer than this for the page, or a badge drawn later than this after its event, is named a concern. */
export const LAG_CONCERN_MS = 100
/** A frame longer than this is a slow frame (the browser's own long-task limit). */
export const SLOW_FRAME_MS = 50
/** Fewer pointer events per second than this during a drag is named a concern. */
export const LOW_EVENT_RATE_HZ = 30
/** No pointer event for this long during a drag is named a concern. */
export const GAP_CONCERN_MS = 150
/** Gaps up to this long belong to continuous movement; a longer one is a pause of the hand and does not lower the event rate. */
export const PAUSE_MS = 100

const KEY = 'seqeditor.dragWatch.v1'
const MAX_DRAGS = 30
const KEEP_MS = 3 * 24 * 60 * 60 * 1000

const round = (n: number) => Math.round(n)

/** PURE: the p-th percentile (0..1) of a list, 0 for an empty one. */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]
}

/** PURE: the gaps between consecutive numbers of a list that is in order. */
function gaps(times: number[]): number[] {
  const out: number[] = []
  for (let i = 1; i < times.length; i++) out.push(times[i] - times[i - 1])
  return out
}

/** PURE: pointer events per second while the pointer moves: events per second over the gaps that are not pauses of the hand. */
export function eventRate(times: number[]): number {
  const moving = gaps(times).filter((g) => g <= PAUSE_MS)
  const total = moving.reduce((a, b) => a + b, 0)
  return moving.length && total > 0 ? round((moving.length / total) * 1000) : 0
}

/** PURE: the numbers of one drag in the form the report prints. */
export function summariseDrag(raw: DragRaw): DragSummary {
  const ms = Math.max(0, raw.t1 - raw.t0)
  const frameGaps = gaps(raw.frameTimes)
  const tasks = raw.longTasks.map((t) => t.duration)
  return {
    at: raw.startedAt,
    map: raw.map,
    seqLen: raw.seqLen,
    dpr: raw.dpr,
    ms: round(ms),
    moves: raw.moveTimes.length,
    hz: eventRate(raw.moveTimes),
    gapMaxMs: round(Math.max(0, ...gaps(raw.moveTimes))),
    delayP95Ms: round(percentile(raw.inputDelays, 0.95)),
    delayMaxMs: round(Math.max(0, ...raw.inputDelays)),
    frames: raw.frameTimes.length,
    frameMaxMs: round(Math.max(0, ...frameGaps)),
    slowFrames: frameGaps.filter((g) => g > SLOW_FRAME_MS).length,
    longTasks: tasks.length,
    longTaskMaxMs: round(Math.max(0, ...tasks)),
    badgeShown: raw.badgeShown,
    badgeMissing: raw.badgeMissing,
    badgeLagMaxMs: round(raw.badgeLagMax),
    outside: raw.outside,
    noButton: raw.noButton,
    changed: raw.changed,
    end: raw.end,
  }
}

/** PURE: what is notable about one drag, in words; empty when every number is ordinary. */
export function dragConcerns(s: DragSummary): string[] {
  const out: string[] = []
  if (s.end === 'pointercancel') out.push('the browser cancelled the drag (pointercancel) before the button was released')
  if (s.end === 'blur') out.push('the window lost the keyboard focus during the drag')
  if (s.delayMaxMs > LAG_CONCERN_MS) out.push(`a pointer event waited ${s.delayMaxMs} ms for the page (busy main thread)`)
  if (s.badgeLagMaxMs > LAG_CONCERN_MS) out.push(`the badge was drawn ${s.badgeLagMaxMs} ms after its pointer event`)
  if (s.frameMaxMs > LAG_CONCERN_MS) out.push(`a frame took ${s.frameMaxMs} ms`)
  if (s.longTasks > 0) out.push(`${s.longTasks} long task(s) in the page, the longest ${s.longTaskMaxMs} ms`)
  if (s.moves > 5 && s.hz > 0 && s.hz < LOW_EVENT_RATE_HZ) out.push(`only ${s.hz} pointer events per second while moving`)
  if (s.moves > 1 && s.gapMaxMs > GAP_CONCERN_MS) out.push(`no pointer event for ${s.gapMaxMs} ms`)
  if (s.badgeMissing > 0) out.push(`the badge was missing in ${s.badgeMissing} frame(s) after the selection had changed`)
  if (s.outside > 0) out.push(`the pointer was outside the window for ${s.outside} event(s)`)
  if (s.noButton > 0) out.push(`${s.noButton} pointer event(s) reported no button held`)
  return out
}

const END_WORD: Record<DragEnd, string> = { pointerup: 'released', pointercancel: 'CANCELLED', blur: 'FOCUS LOST', unmounted: 'window closed' }

/** PURE: one line per drag, oldest first, concerns on the line below. */
export function formatDrags(drags: DragSummary[]): string {
  return drags
    .map((s) => {
      const when = s.at.replace('T', ' ').replace(/\.\d+Z$/, 'Z')
      const size = s.seqLen >= 1000 ? `${Math.round(s.seqLen / 100) / 10} kb` : `${s.seqLen} bp`
      const head = `${when}  ${s.map} map, ${size}, ${s.ms} ms, ${END_WORD[s.end]}${s.changed ? '' : ', selection never changed'}`
      const body =
        `    pointer: ${s.moves} events, ${s.hz} per s, longest gap ${s.gapMaxMs} ms, outside window ${s.outside}, no button ${s.noButton}\n` +
        `    page: event waited p95 ${s.delayP95Ms} / max ${s.delayMaxMs} ms, ${s.frames} frames (longest ${s.frameMaxMs} ms, over ${SLOW_FRAME_MS} ms: ${s.slowFrames}), long tasks ${s.longTasks} (longest ${s.longTaskMaxMs} ms)\n` +
        `    badge: drawn in ${s.badgeShown} commits, missing after a change in ${s.badgeMissing}, latest after its event ${s.badgeLagMaxMs} ms, pixel ratio ${s.dpr}`
      const concerns = dragConcerns(s)
      return concerns.length ? `${head}\n${body}\n    !! ${concerns.join('; ')}` : `${head}\n${body}`
    })
    .join('\n')
}

/** PURE: one sentence over a list of drags, for the part of the report that stays outside the fold. */
export function summariseDrags(drags: DragSummary[]): string {
  if (!drags.length) return 'No selection drag recorded.'
  const flagged = drags.filter((s) => dragConcerns(s).length)
  const first = `${drags.length} selection drag(s) recorded, ${flagged.length} with something notable.`
  if (!flagged.length) return first
  const counts = new Map<string, number>()
  for (const s of flagged) for (const c of dragConcerns(s)) counts.set(c.replace(/\d+/g, 'N'), (counts.get(c.replace(/\d+/g, 'N')) ?? 0) + 1)
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([text, n]) => `${text} (${n}x)`)
  return `${first} Most frequent: ${top.join('; ')}.`
}

function load(): DragSummary[] {
  const cutoff = Date.now() - KEEP_MS
  return readJSON<DragSummary[]>(KEY, []).filter((d) => d && typeof d.at === 'string' && Date.parse(d.at) >= cutoff)
}

/** Every recorded drag of the last three days, oldest first. */
export function recordedDrags(): DragSummary[] {
  return load()
}

export function clearRecordedDrags(): void {
  writeJSON(KEY, [])
}

function remember(s: DragSummary): void {
  writeJSON(KEY, [...load(), s].slice(-MAX_DRAGS))
}

// ---- the long tasks of the page, observed once --------------------------------------------------------------------------------
let longTaskLog: { start: number; duration: number }[] = []
let observing = false
function observeLongTasks(): void {
  if (observing || typeof PerformanceObserver === 'undefined') return
  observing = true
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) longTaskLog.push({ start: e.startTime, duration: e.duration })
      if (longTaskLog.length > 400) longTaskLog = longTaskLog.slice(-200)
    }).observe({ entryTypes: ['longtask'] })
  } catch {
    /* the browser does not report long tasks: the field stays 0 */
  }
}

export interface DragRecording {
  /** One pointer event of the drag, as the page handles it. */
  move(e: PointerEvent): void
  /** One commit of the badge component: `shown`, `missing` (a selection had changed and there is no badge) or `none`. */
  commit(state: 'shown' | 'missing' | 'none'): void
  /** The drag is over; the summary is stored. */
  end(reason: DragEnd, selectionChanged: boolean): DragSummary | null
}

/** Starts recording a drag; it begins when the pointer has travelled far enough to be a drag. */
export function startDragRecording(info: { map: DragMap; seqLen: number }): DragRecording {
  observeLongTasks()
  const now = () => performance.now()
  const raw: DragRaw = {
    startedAt: new Date().toISOString(),
    map: info.map,
    seqLen: info.seqLen,
    dpr: typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
    t0: now(),
    t1: now(),
    moveTimes: [],
    inputDelays: [],
    frameTimes: [],
    longTasks: [],
    badgeShown: 0,
    badgeMissing: 0,
    badgeLagMax: 0,
    outside: 0,
    noButton: 0,
    changed: false,
    end: 'pointerup',
  }
  let alive = true
  let lastMove = raw.t0
  let raf = 0
  const tick = (ts: number) => {
    if (!alive) return
    raw.frameTimes.push(ts)
    raf = requestAnimationFrame(tick)
  }
  if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(tick)
  return {
    move(e) {
      const t = now()
      raw.moveTimes.push(t)
      raw.inputDelays.push(Math.max(0, t - e.timeStamp))
      lastMove = t
      if (typeof window !== 'undefined' && (e.clientX < 0 || e.clientY < 0 || e.clientX > window.innerWidth || e.clientY > window.innerHeight)) raw.outside++
      if (e.buttons === 0) raw.noButton++
    },
    commit(state) {
      if (state === 'shown') {
        raw.badgeShown++
        raw.badgeLagMax = Math.max(raw.badgeLagMax, now() - lastMove)
      } else if (state === 'missing') raw.badgeMissing++
    },
    end(reason, selectionChanged) {
      if (!alive) return null
      alive = false
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
      raw.t1 = now()
      raw.end = reason
      raw.changed = selectionChanged
      raw.longTasks = longTaskLog.filter((l) => l.start + l.duration >= raw.t0 && l.start <= raw.t1)
      // a press that never travelled is a click, not a drag
      if (raw.moveTimes.length < 2) return null
      const s = summariseDrag(raw)
      remember(s)
      return s
    },
  }
}
