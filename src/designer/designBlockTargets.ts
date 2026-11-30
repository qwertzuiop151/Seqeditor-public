// Which blocks of which open Designer windows can take a sequence from another window, and which one WAITS for it (issue #219, 29.11.2026).
// A design window registers itself here (DesignEditor, on mount) so that the right-click menus of a sequence window can offer its blocks, and so that
// "Add to Custom cloning" can fill the block that waits instead of appending to the list of Custom cloning. Plain module state with subscribers, like the list of
// parts (tools/cloning/assemblyParts.ts): no React, no DOM.
//
// Only ONE block waits at a time, in the whole app: setting another one to wait takes the wait from the first. A wait ends when the sequence arrives, when it
// is cancelled, when the block goes (deleted, or taken away by an undo) and when its window closes (the editor reports each).
import { UNTITLED_DESIGN, blockName } from './designModel'
import type { BlockPart, Design } from './designTypes'

export interface DesignTarget {
  /** The design as its window holds it now. */
  design: () => Design
  /** Put `part` in the block; false where the block is gone. */
  fill: (blockId: string, part: BlockPart) => boolean
}

export interface OpenBlock {
  id: string
  name: string
  /** The block holds a sequence already (filling it replaces that). */
  filled: boolean
}

export interface OpenDesign {
  key: string
  title: string
  blocks: OpenBlock[]
}

/** Where a sequence went: the names the toast and the menu use. */
export interface FilledBlock {
  designTitle: string
  blockName: string
}

export interface WaitingBlock {
  key: string
  blockId: string
}

const targets = new Map<string, DesignTarget>()
let waiting: WaitingBlock | null = null
let counter = 0
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

/** Tell `onChange` whenever a design window opens or closes or the waiting block changes; returns the way to stop (for `useSyncExternalStore`). */
export function subscribeDesignTargets(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => void listeners.delete(onChange)
}

/** The block that waits for a sequence, or null. The same object until the wait changes, so a view can read it with `useSyncExternalStore`. */
export const getWaitingBlock = (): WaitingBlock | null => waiting

/** Make a design window known; `key` names it from now on. The returned function takes it away again (a wait for one of its blocks ends with it). */
export function registerDesignTarget(target: DesignTarget): { key: string; unregister: () => void } {
  const key = `design-${++counter}`
  targets.set(key, target)
  notify()
  return {
    key,
    unregister: () => {
      targets.delete(key)
      if (waiting?.key === key) waiting = null
      notify()
    },
  }
}

/** The name a block is shown under: its own, or the default of its place when the name is empty. */
const nameOf = (design: Design, i: number): string => design.boxes[i].name.trim() || blockName(i + 1)

/** The open designs that have a block, in the order their windows were opened. */
export function openDesigns(): OpenDesign[] {
  const out: OpenDesign[] = []
  for (const [key, t] of targets) {
    const design = t.design()
    if (!design.boxes.length) continue
    out.push({ key, title: design.title.trim() || UNTITLED_DESIGN, blocks: design.boxes.map((b, i) => ({ id: b.id, name: nameOf(design, i), filled: !!b.part })) })
  }
  return out
}

/** Which block waits, by name; null while none does (or the block is gone). */
export function waitingBlockNames(): FilledBlock | null {
  if (!waiting) return null
  return namesOf(waiting.key, waiting.blockId)
}

function namesOf(key: string, blockId: string): FilledBlock | null {
  const t = targets.get(key)
  if (!t) return null
  const design = t.design()
  const i = design.boxes.findIndex((b) => b.id === blockId)
  return i < 0 ? null : { designTitle: design.title.trim() || UNTITLED_DESIGN, blockName: nameOf(design, i) }
}

/** Set a block to wait for a sequence from another window; a block that waited before stops. */
export function waitForSequence(key: string, blockId: string): void {
  if (!targets.has(key)) return
  waiting = { key, blockId }
  notify()
}

/** Stop waiting (no block waits afterwards). */
export function cancelWaiting(): void {
  if (!waiting) return
  waiting = null
  notify()
}

/** Put `part` in a block the user chose. Null where the design window or the block is gone. A wait for that block ends with the fill. */
export function fillDesignBlock(key: string, blockId: string, part: BlockPart): FilledBlock | null {
  const t = targets.get(key)
  const names = namesOf(key, blockId)
  if (!t || !names || !t.fill(blockId, part)) return null
  if (waiting?.key === key && waiting.blockId === blockId) cancelWaiting()
  return names
}

/** Put `part` in the block that waits, if one does. Null (nothing done) when no block waits, or the one that waited is gone: the wait is over either way. */
export function fillWaitingBlock(part: BlockPart): FilledBlock | null {
  if (!waiting) return null
  const { key, blockId } = waiting
  const filled = fillDesignBlock(key, blockId, part)
  cancelWaiting()
  return filled
}

/** Test hook: forget every registered window and the wait. */
export function resetDesignTargetsForTest(): void {
  targets.clear()
  waiting = null
  counter = 0
  notify()
}
