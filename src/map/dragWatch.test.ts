// The record of a selection drag (issue #234): what is counted, what is named a concern, what the report prints, what is kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLocalStorageMock } from '../enzymes/localStorageMock'
import {
  clearRecordedDrags,
  dragConcerns,
  formatDrags,
  percentile,
  recordedDrags,
  startDragRecording,
  summariseDrag,
  summariseDrags,
  type DragRaw,
  type DragSummary,
} from './dragWatch'

beforeEach(() => {
  installLocalStorageMock()
  vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1.75 })
})
afterEach(() => vi.unstubAllGlobals())

/** A calm drag: 100 events 10 ms apart, 60 frames 16.7 ms apart, a badge in every commit. */
function calm(over: Partial<DragRaw> = {}): DragRaw {
  return {
    startedAt: '2026-12-07T17:00:00.000Z',
    map: 'sequence',
    seqLen: 428000,
    dpr: 1.75,
    t0: 1000,
    t1: 2000,
    moveTimes: Array.from({ length: 100 }, (_, i) => 1000 + i * 10),
    inputDelays: Array.from({ length: 100 }, () => 4),
    frameTimes: Array.from({ length: 60 }, (_, i) => 1000 + i * 16.7),
    longTasks: [],
    badgeShown: 90,
    badgeMissing: 0,
    badgeLagMax: 12,
    outside: 0,
    noButton: 0,
    changed: true,
    end: 'pointerup',
    ...over,
  }
}

describe('percentile', () => {
  it('is 0 for an empty list and the value itself for one', () => {
    expect(percentile([], 0.95)).toBe(0)
    expect(percentile([7], 0.95)).toBe(7)
  })
  it('takes the nearest rank', () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5)).toBe(5)
    expect(percentile([10, 1, 5, 3, 2, 4, 6, 7, 8, 9], 0.95)).toBe(10)
  })
})

describe('summariseDrag', () => {
  it('rates the pointer over the movement, not over the pauses of the hand', () => {
    // 11 events 10 ms apart, then a pause of 2 s, then 11 more: still 100 events per second while moving
    const times = [...Array.from({ length: 11 }, (_, i) => 1000 + i * 10), ...Array.from({ length: 11 }, (_, i) => 3100 + i * 10)]
    expect(summariseDrag(calm({ moveTimes: times, inputDelays: Array(22).fill(2), t1: 3300 })).hz).toBe(100)
    expect(summariseDrag(calm({ moveTimes: [1000, 1500, 2000], inputDelays: [1, 1, 1] })).hz).toBe(0)
  })
  it('counts events, their rate, the longest gap and the waiting time of an event', () => {
    const s = summariseDrag(calm({ inputDelays: [2, 3, 4, 250, 5] }))
    expect(s.moves).toBe(100)
    expect(s.hz).toBe(100)
    expect(s.gapMaxMs).toBe(10)
    expect(s.delayMaxMs).toBe(250)
    expect(s.delayP95Ms).toBe(250)
  })
  it('counts the slow frames and the long tasks inside the drag', () => {
    const frameTimes = [1000, 1016, 1032, 1200, 1216] // one frame of 168 ms
    const s = summariseDrag(calm({ frameTimes, longTasks: [{ start: 1040, duration: 160 }] }))
    expect(s.frames).toBe(5)
    expect(s.frameMaxMs).toBe(168)
    expect(s.slowFrames).toBe(1)
    expect(s.longTasks).toBe(1)
    expect(s.longTaskMaxMs).toBe(160)
  })
  it('carries the map, the length, the pixel ratio and the way the drag ended', () => {
    const s = summariseDrag(calm({ map: 'circular', end: 'pointercancel' }))
    expect(s).toMatchObject({ map: 'circular', seqLen: 428000, dpr: 1.75, end: 'pointercancel', badgeShown: 90, badgeMissing: 0 })
  })
  it('does not fail on a drag without frames or events', () => {
    const s = summariseDrag(calm({ moveTimes: [], inputDelays: [], frameTimes: [], t1: 1000 }))
    expect(s).toMatchObject({ moves: 0, hz: 0, gapMaxMs: 0, delayMaxMs: 0, frames: 0, frameMaxMs: 0 })
  })
})

describe('dragConcerns', () => {
  it('names nothing for a calm drag', () => {
    expect(dragConcerns(summariseDrag(calm()))).toEqual([])
  })
  it('names a drag the browser cancelled or that lost the focus', () => {
    expect(dragConcerns(summariseDrag(calm({ end: 'pointercancel' }))).join(' ')).toContain('pointercancel')
    expect(dragConcerns(summariseDrag(calm({ end: 'blur' }))).join(' ')).toContain('lost the keyboard focus')
  })
  it('names an event that waited for the page, a late badge and a slow frame', () => {
    const text = dragConcerns(summariseDrag(calm({ inputDelays: [4, 180], badgeLagMax: 140, frameTimes: [1000, 1020, 1200] }))).join(' | ')
    expect(text).toContain('waited 180 ms')
    expect(text).toContain('drawn 140 ms after')
    expect(text).toContain('a frame took 180 ms')
  })
  it('names a low event rate, a gap, a missing badge, the pointer outside the window and events without a button', () => {
    const slow = calm({ moveTimes: [1000, 1060, 1120, 1180, 1240, 1300, 1360, 1700], inputDelays: Array(8).fill(3), t1: 1800, outside: 2, noButton: 1, badgeMissing: 4 })
    const text = dragConcerns(summariseDrag(slow)).join(' | ')
    expect(text).toContain('only 17 pointer events per second while moving')
    expect(text).toContain('no pointer event for 340 ms')
    expect(text).toContain('missing in 4 frame')
    expect(text).toContain('outside the window for 2')
    expect(text).toContain('no button held')
  })
})

describe('what the report prints', () => {
  const calmSummary = summariseDrag(calm())
  const busySummary = summariseDrag(calm({ inputDelays: [4, 300], end: 'pointercancel' }))
  it('lists every drag with its numbers and puts the concern under the drag that has one', () => {
    const text = formatDrags([calmSummary, busySummary])
    expect(text.match(/sequence map, 428 kb/g)).toHaveLength(2)
    expect(text).toContain('pointer: 100 events, 100 per s')
    expect(text).toContain('CANCELLED')
    expect(text.split('\n').filter((l) => l.includes('!!'))).toHaveLength(1)
  })
  it('says in one sentence how many drags had something notable and what was most frequent', () => {
    expect(summariseDrags([])).toBe('No selection drag recorded.')
    expect(summariseDrags([calmSummary])).toBe('1 selection drag(s) recorded, 0 with something notable.')
    const s = summariseDrags([calmSummary, busySummary, busySummary])
    expect(s).toContain('3 selection drag(s) recorded, 2 with something notable.')
    expect(s).toContain('Most frequent')
    expect(s).toContain('(2x)')
  })
})

describe('the record that is kept', () => {
  const stamp = (e: Partial<PointerEvent>) => ({ timeStamp: performance.now() - 5, clientX: 10, clientY: 10, buttons: 1, ...e }) as PointerEvent
  it('stores a drag with two or more events, and not a press that never travelled', () => {
    const a = startDragRecording({ map: 'linear', seqLen: 4400 })
    a.move(stamp({}))
    expect(a.end('pointerup', false)).toBeNull()
    const b = startDragRecording({ map: 'linear', seqLen: 4400 })
    b.move(stamp({}))
    b.move(stamp({ buttons: 0, clientX: -4 }))
    b.commit('shown')
    b.commit('missing')
    const kept = b.end('pointercancel', true)
    expect(kept).toMatchObject({ map: 'linear', moves: 2, end: 'pointercancel', changed: true, badgeShown: 1, badgeMissing: 1, outside: 1, noButton: 1 })
    expect(recordedDrags()).toHaveLength(1)
    expect(recordedDrags()[0].delayMaxMs).toBeGreaterThanOrEqual(5)
  })
  it('ends once: a second end of the same drag stores nothing more', () => {
    const r = startDragRecording({ map: 'sequence', seqLen: 100 })
    r.move(stamp({}))
    r.move(stamp({}))
    expect(r.end('pointerup', true)).not.toBeNull()
    expect(r.end('blur', true)).toBeNull()
    expect(recordedDrags()).toHaveLength(1)
  })
  it('keeps the last 30 and drops anything older than three days on read', () => {
    for (let i = 0; i < 35; i++) {
      const r = startDragRecording({ map: 'sequence', seqLen: i })
      r.move(stamp({}))
      r.move(stamp({}))
      r.end('pointerup', true)
    }
    expect(recordedDrags()).toHaveLength(30)
    expect(recordedDrags()[29].seqLen).toBe(34)
    const old: DragSummary = { ...summariseDrag(calm()), at: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString() }
    localStorage.setItem('seqeditor.dragWatch.v1', JSON.stringify([old]))
    expect(recordedDrags()).toEqual([])
    clearRecordedDrags()
    expect(recordedDrags()).toEqual([])
  })
})
