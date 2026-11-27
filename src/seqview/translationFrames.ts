// BL-17 — pure reading-frame model (no OVE/store imports so it unit-tests cleanly).
//
// OVE stores whole-sequence reading-frame translations in its `frameTranslations`
// slice, keyed by frame OFFSET as strings: forward frames "1","2","3" and reverse
// frames "-1","-2","-3". Each active key renders a translation spanning the WHOLE
// sequence in that frame (that is OVE's native 6-frame translation — the default
// behaviour BL-17 asks for; ORF-only is a separate track, see oveTranslation.ts).
//
// The author thinks in six numbered frames — 1,2,3 = top/forward, 4,5,6 =
// bottom/reverse — so this module maps that mental model onto OVE's keys.

export type OveFrameKey = '1' | '2' | '3' | '-1' | '-2' | '-3'

// Top = forward frames (user 1-3), bottom = reverse frames (user 4-6).
export const TOP_FRAMES: readonly OveFrameKey[] = ['1', '2', '3']
export const BOTTOM_FRAMES: readonly OveFrameKey[] = ['-1', '-2', '-3']
export const ALL_FRAMES: readonly OveFrameKey[] = [...TOP_FRAMES, ...BOTTOM_FRAMES]

// User-facing frame number (1-6) -> OVE slice key.
const USER_TO_OVE: Record<number, OveFrameKey> = {
  1: '1',
  2: '2',
  3: '3',
  4: '-1',
  5: '-2',
  6: '-3',
}

export function userFrameToOveKey(n: number): OveFrameKey {
  const key = USER_TO_OVE[n]
  if (!key) throw new Error(`invalid reading frame: ${n} (expected 1-6)`)
  return key
}

// Inverse: OVE key -> the label the author expects (frames 1-6).
export function oveKeyToUserFrame(key: OveFrameKey): number {
  const n = Number(key)
  return n > 0 ? n : 3 - n // "-1"->4, "-2"->5, "-3"->6
}

export type FrameState = Partial<Record<OveFrameKey, boolean>>

// True only when EVERY key in the group is active — drives the "All top / All
// bottom" group checkboxes (checked === whole group on).
export function allFramesActive(frames: FrameState, keys: readonly OveFrameKey[]): boolean {
  return keys.every((k) => frames[k] === true)
}

export function anyFrameActive(
  frames: FrameState,
  keys: readonly OveFrameKey[] = ALL_FRAMES,
): boolean {
  return keys.some((k) => frames[k] === true)
}

export function activeFrameCount(frames: FrameState): number {
  return ALL_FRAMES.filter((k) => frames[k] === true).length
}
