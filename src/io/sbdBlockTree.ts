// The BLOCK TREE of a `.sbd` section, read and written as a tree.
//
// Four kinds of section hold tagged blocks: `UVCB`, `UVTL` and every `FXIF` section begin with the
// 17-byte magic "CommonBlockFmt\0\0\0" and continue as ONE exact chain of blocks; `UVSI` has a
// 580-byte head in front of the same thing. A block is
//
//     [8-byte NUL-padded ASCII tag][u32 LITTLE-endian payload length][payload]
//
// and a payload is either raw bytes (a leaf) or a small head followed by an exact chain of blocks
// (a container). Measured over the whole corpus (dev/sbd-re/section-and-block-tree-corpus-census.py,
// 2026-11-22): 572 of 572 files, every such section parses exactly, 363 distinct block paths.
//
// WHY A TREE AND NOT OFFSETS: inserting bytes into a nested block means every enclosing block
// states a larger length. Computing which length fields enclose an insertion point was the source
// of three separate defects (a container whose head the grammar could not descend left its
// children's lengths unraised). Here nothing is patched: the tree is changed and `serializeBlocks`
// states every length from the content, so a length cannot disagree with what it describes.
// A parse followed by a serialisation reproduces the bytes exactly, whatever the content, because
// container heads are kept verbatim (gate dev/sbd-re/block-tree-roundtrip-byte-identical-gate.mjs).

export const BLOCK_MAGIC: Uint8Array = (() => {
  const text = 'CommonBlockFmt'
  const out = new Uint8Array(17)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)
  return out
})()

const TAG_FIELD = 8
const HEADER = TAG_FIELD + 4
/** Head sizes a container's payload may begin with, in the order they are tried. */
const HEAD_SIZES = [0, 4, 6, 2, 8, 1, 9] as const
const MAX_DEPTH = 24

export interface SbdBlockNode {
  tag: string
  /** A container's bytes in front of its children (a count, a version); empty for a leaf. */
  head: Uint8Array
  /** The children of a container, or null for a leaf. */
  children: SbdBlockNode[] | null
  /** A leaf's content. Ignored for a container. */
  payload: Uint8Array
}

const u32le = (b: Uint8Array, at: number): number =>
  (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0

function headerAt(buf: Uint8Array, at: number, end: number): { tag: string; payload: number; length: number } | null {
  if (at + HEADER > end) return null
  let tag = ''
  let i = 0
  for (; i < TAG_FIELD; i++) {
    const c = buf[at + i]
    if (c === 0) break
    const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
    if (!(letter || (i > 0 && ((c >= 48 && c <= 57) || c === 95)))) return null
    tag += String.fromCharCode(c)
  }
  if (tag.length < 3) return null
  for (let k = i; k < TAG_FIELD; k++) if (buf[at + k] !== 0) return null
  const length = u32le(buf, at + TAG_FIELD)
  if (at + HEADER + length > end) return null
  return { tag, payload: at + HEADER, length }
}

function chain(buf: Uint8Array, start: number, end: number, depth: number): SbdBlockNode[] | null {
  const out: SbdBlockNode[] = []
  let at = start
  while (at < end) {
    const h = headerAt(buf, at, end)
    if (!h) return null
    const pend = h.payload + h.length
    let node: SbdBlockNode | null = null
    if (h.length >= HEADER && depth < MAX_DEPTH) {
      for (const skip of HEAD_SIZES) {
        if (h.payload + skip > pend) continue
        const children = chain(buf, h.payload + skip, pend, depth + 1)
        if (children && children.length) {
          node = { tag: h.tag, head: buf.slice(h.payload, h.payload + skip), children, payload: EMPTY }
          break
        }
      }
    }
    out.push(node ?? { tag: h.tag, head: EMPTY, children: null, payload: buf.slice(h.payload, pend) })
    at = pend
  }
  return at === end ? out : null
}

const EMPTY = new Uint8Array(0)

/** The blocks of `bytes[start..]` as a tree, or null unless they fill the range exactly. */
export function parseBlocks(bytes: Uint8Array, start = 0, end = bytes.length): SbdBlockNode[] | null {
  return chain(bytes, start, end, 0)
}

function sizeOf(node: SbdBlockNode): number {
  if (!node.children) return HEADER + node.payload.length
  let n = HEADER + node.head.length
  for (const c of node.children) n += sizeOf(c)
  return n
}

function writeNode(node: SbdBlockNode, out: Uint8Array, at: number): number {
  if (node.tag.length > TAG_FIELD) throw new Error(`sbd: block tag "${node.tag}" is longer than eight characters`)
  for (let i = 0; i < node.tag.length; i++) out[at + i] = node.tag.charCodeAt(i)
  const length = sizeOf(node) - HEADER
  out[at + 8] = length & 0xff
  out[at + 9] = (length >>> 8) & 0xff
  out[at + 10] = (length >>> 16) & 0xff
  out[at + 11] = (length >>> 24) & 0xff
  let p = at + HEADER
  if (!node.children) {
    out.set(node.payload, p)
    return p + node.payload.length
  }
  out.set(node.head, p)
  p += node.head.length
  for (const c of node.children) p = writeNode(c, out, p)
  return p
}

/** The bytes of a chain of blocks; every length is stated from the content. */
export function serializeBlocks(nodes: readonly SbdBlockNode[]): Uint8Array {
  let total = 0
  for (const n of nodes) total += sizeOf(n)
  const out = new Uint8Array(total)
  let at = 0
  for (const n of nodes) at = writeNode(n, out, at)
  return out
}

/** Every node on `path` (a tag per level) under `nodes`, in file order. */
export function findBlocks(nodes: readonly SbdBlockNode[], path: readonly string[]): SbdBlockNode[] {
  const out: SbdBlockNode[] = []
  const walk = (list: readonly SbdBlockNode[], depth: number): void => {
    for (const n of list) {
      if (n.tag !== path[depth]) continue
      if (depth === path.length - 1) out.push(n)
      else if (n.children) walk(n.children, depth + 1)
    }
  }
  walk(nodes, 0)
  return out
}

/** Every node with this tag whose parent has `parentTag`, anywhere in the tree, in file order. */
export function findBlocksUnder(nodes: readonly SbdBlockNode[], parentTag: string, tag: string): SbdBlockNode[] {
  const out: SbdBlockNode[] = []
  const walk = (list: readonly SbdBlockNode[], parent: string): void => {
    for (const n of list) {
      if (n.tag === tag && parent === parentTag) out.push(n)
      if (n.children) walk(n.children, n.tag)
    }
  }
  walk(nodes, '')
  return out
}

/** A leaf block. */
export function leafBlock(tag: string, payload: Uint8Array): SbdBlockNode {
  return { tag, head: EMPTY, children: null, payload }
}
