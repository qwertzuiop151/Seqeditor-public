// The coordinate rule for a base edit, tested on its own.
//
// The whole operation was proved against two real SeqBuilder files (a corpus script of the old
// writer, deleted 2026-11-24), which needs the gitignored corpus. These tests pin the rule itself — including the case that makes it
// non-obvious: an origin-spanning annotation is stored with an end BEYOND the sequence length, so a
// deletion can be passed more than once and the coordinate must move by a multiple of the delta.
// SeqBuilder moved `pUC19` from (4016, 6527) to (4006, 6507) on a 4410-base plasmid when ten bases
// went away at 2000 — start by 10, end by 20. Any implementation that clamps to the sequence length
// gets every ordinary feature right and this one wrong.
import { describe, expect, it } from 'vitest'
import { findSequenceSpan, remapCoordinate, spliceSequenceBytes } from './sbdSequence'

const N = 4410

describe('remapCoordinate', () => {
  const del = { start: 2000, deleted: 10, inserted: '' }

  it('leaves anything in front of the edit alone', () => {
    expect(remapCoordinate(1, del, N)).toBe(1)
    expect(remapCoordinate(1984, del, N)).toBe(1984)
    expect(remapCoordinate(1999, del, N)).toBe(1999)
  })

  it('collapses a coordinate that falls inside a deleted stretch', () => {
    // SeqBuilder: L4440 (1984, 2001) -> (1984, 1999)
    expect(remapCoordinate(2000, del, N)).toBe(1999)
    expect(remapCoordinate(2001, del, N)).toBe(1999)
    expect(remapCoordinate(2009, del, N)).toBe(1999)
  })

  it('shifts a coordinate behind the edit once', () => {
    expect(remapCoordinate(2010, del, N)).toBe(2000)
    expect(remapCoordinate(4047, del, N)).toBe(4037) // M13/pUC Forward
  })

  it('shifts an UNROLLED coordinate once per lap it has passed', () => {
    // pUC19 (4016, 6527) -> (4006, 6507): the end is past the origin, so it clears the deleted
    // stretch on both laps.
    expect(remapCoordinate(4016, del, N)).toBe(4006)
    expect(remapCoordinate(6527, del, N)).toBe(6507)
    // Four laps out, clear of the removed stretch on each: four deltas.
    expect(remapCoordinate(2000 + 3 * N + 15, del, N)).toBe(2000 + 3 * N + 15 - 40)
    // ... but land INSIDE the fourth copy of the removed stretch and it collapses instead. Writing
    // this test the naive way (`+ 5`) produced exactly that and looked like a bug in the code.
    expect(remapCoordinate(2000 + 3 * N + 5, del, N)).toBe(2000 + 3 * N - 1)
  })

  it('handles an insert at the front, which moves everything', () => {
    const ins = { start: 1, deleted: 0, inserted: 'AAAAAAAAAA' }
    expect(remapCoordinate(2, ins, 4400)).toBe(12) // source feature (2, 4400) -> (12, 4410)
    expect(remapCoordinate(4400, ins, 4400)).toBe(4410)
    expect(remapCoordinate(1, ins, 4400)).toBe(11)
  })

  it('treats a replacement as a delete and an insert together', () => {
    const swap = { start: 100, deleted: 5, inserted: 'AAA' }
    expect(remapCoordinate(99, swap, N)).toBe(99)
    expect(remapCoordinate(101, swap, N)).toBe(99) // inside the removed stretch
    expect(remapCoordinate(105, swap, N)).toBe(103) // behind it, by -2
  })
})

describe('spliceSequenceBytes', () => {
  // A minimal file-shaped buffer: the producer string is the anchor the reader and the writer share.
  const HEAD = 'Written by SeqBuilder Pro version 17.5.0.48'
  const build = (seq: string): Uint8Array => {
    // NUL bytes, not spaces: in a real file binary follows the bases, and the span finder has
    // to stop at the first non-base byte whatever it is. Written as escapes so git can still diff
    // this file (the guard in noRawControlChars.test.ts exists because raw NULs once broke that).
    const tail = '\u0000\u0000TAILTAIL'
    const text = HEAD + seq + tail
    const out = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)
    return out
  }
  const readSeq = (buf: Uint8Array): string => {
    const span = findSequenceSpan(buf)!
    return String.fromCharCode(...buf.subarray(span.at, span.at + span.length))
  }

  it('finds the sequence behind the producer string, not the longest run of bases', () => {
    const buf = build('ACGTACGTAC')
    expect(findSequenceSpan(buf)).toEqual({ at: HEAD.length, length: 10 })
  })

  it('ignores a longer run of bases elsewhere in the file', () => {
    // A .sbd also embeds a GenBank rendering of itself, bases and all. A "longest ACGT run" search
    // can land in that copy, and a writer editing the wrong one leaves the file self-contradictory.
    const decoy = 'ACGT'.repeat(50)
    const buf = build('ACGTACGTAC')
    const withDecoy = new Uint8Array(buf.length + decoy.length)
    withDecoy.set(buf, 0)
    for (let i = 0; i < decoy.length; i++) withDecoy[buf.length + i] = decoy.charCodeAt(i)
    expect(findSequenceSpan(withDecoy)).toEqual({ at: HEAD.length, length: 10 })
  })

  it('inserts, deletes and replaces at the right place', () => {
    expect(readSeq(spliceSequenceBytes(build('ACGTACGTAC'), { start: 1, deleted: 0, inserted: 'TTT' }).buffer))
      .toBe('TTTACGTACGTAC')
    expect(readSeq(spliceSequenceBytes(build('ACGTACGTAC'), { start: 3, deleted: 4, inserted: '' }).buffer))
      .toBe('ACGTAC')
    expect(readSeq(spliceSequenceBytes(build('ACGTACGTAC'), { start: 3, deleted: 2, inserted: 'NN' }).buffer))
      .toBe('ACNNACGTAC')
  })

  it('reports the delta and keeps the bytes behind the sequence intact', () => {
    const buf = build('ACGTACGTAC')
    const { buffer, delta, length } = spliceSequenceBytes(buf, { start: 11, deleted: 0, inserted: 'GG' })
    expect(delta).toBe(2)
    expect(length).toBe(12)
    expect(readSeq(buffer)).toBe('ACGTACGTACGG')
    expect(String.fromCharCode(...buffer.subarray(buffer.length - 8))).toBe('TAILTAIL')
  })

  it('refuses an edit outside the sequence or a non-base insert', () => {
    const buf = build('ACGTACGTAC')
    expect(() => spliceSequenceBytes(buf, { start: 0, deleted: 0, inserted: 'A' })).toThrow(/outside the sequence/)
    expect(() => spliceSequenceBytes(buf, { start: 9, deleted: 5, inserted: '' })).toThrow(/cannot delete/)
    expect(() => spliceSequenceBytes(buf, { start: 1, deleted: 0, inserted: 'AXA' })).toThrow(/not a base/)
  })
})
