// The exons of a JOINED annotation (`join(...)`) inside a stretch of a circle (util/rangeGeometry.ts joinedAnnotationPieces): the one clipping that the parts cut from a source (Custom cloning) and the
// fragments of Golden Gate share. Expected values follow from the arrangement written in each test; the last test compares with a model that walks the bases one by one and shares no code with the
// function.
import { describe, expect, it } from 'vitest'
import { annotationPieces, joinedAnnotationPieces, type AnnotationPiece } from './rangeGeometry'

const N = 1000
/** The pieces of the annotation's whole stretch (its first base to its last, introns included) in a stretch, then the exons in them. */
function exonsIn(exons: { start: number; end: number }[], stretchStart: number, stretchLength: number, n = N) {
  const first = exons[0].start
  const last = exons[exons.length - 1].end
  return joinedAnnotationPieces(annotationPieces(first, last, stretchStart, stretchLength, n), exons, stretchStart, stretchLength, n)
}
const spans = (r: ReturnType<typeof exonsIn>) => r.map((j) => ({ from: j.from, to: j.to, exons: j.exons, ends: [j.piece.cutStart, j.piece.cutEnd], bases: j.bases }))

describe('a stretch that holds the whole joined annotation', () => {
  it('holds its exons, each as it lies, from the first base of the first exon to the last base of the last, and nothing is cut', () => {
    // exons 120..139 and 160..189 (20 + 30 bases); the stretch 100..299
    expect(spans(exonsIn([{ start: 120, end: 139 }, { start: 160, end: 189 }], 100, 200))).toEqual([
      { from: 20, to: 90, exons: [{ from: 20, to: 40 }, { from: 60, to: 90 }], ends: [false, false], bases: 50 },
    ])
  })
})

describe('a stretch that cuts the annotation', () => {
  const exons = [{ start: 120, end: 139 }, { start: 160, end: 189 }, { start: 220, end: 229 }] // 20 + 30 + 10 = 60 bases

  it('through the first exon: the exon keeps the bases that are inside, and the left end is cut', () => {
    expect(spans(exonsIn(exons, 130, 200))).toEqual([{ from: 0, to: 100, exons: [{ from: 0, to: 10 }, { from: 30, to: 60 }, { from: 90, to: 100 }], ends: [true, false], bases: 60 }])
  })

  it('in the first intron: the first exon is gone, the piece begins at the second exon and not at the stretch\'s edge, and the left end is cut', () => {
    expect(spans(exonsIn(exons, 145, 200))).toEqual([{ from: 15, to: 85, exons: [{ from: 15, to: 45 }, { from: 75, to: 85 }], ends: [true, false], bases: 60 }])
  })

  it('in the last intron: the last exon is gone, the piece ends at the second exon and not at the stretch\'s edge, and the right end is cut', () => {
    expect(spans(exonsIn(exons, 100, 110))).toEqual([{ from: 20, to: 90, exons: [{ from: 20, to: 40 }, { from: 60, to: 90 }], ends: [false, true], bases: 60 }])
  })

  it('inside one exon: one exon, so that the caller sees an ordinary range', () => {
    expect(spans(exonsIn(exons, 165, 10))).toEqual([{ from: 0, to: 10, exons: [{ from: 0, to: 10 }], ends: [true, true], bases: 60 }])
  })

  it('inside an intron altogether: nothing of the annotation is in the stretch', () => {
    expect(exonsIn(exons, 140, 20)).toEqual([])
    expect(exonsIn(exons, 190, 30)).toEqual([])
  })

  it('beyond the annotation: no piece at all', () => {
    expect(exonsIn(exons, 400, 100)).toEqual([])
  })
})

describe('the origin of the circle', () => {
  it('a stretch across it holds exons on both sides of it, each at its offset from the stretch\'s first base', () => {
    // exons 900..949 and 20..59 (the intron runs over the origin); the stretch begins at 880 and is 200 bases long: it ends at base 79
    const exons = [{ start: 900, end: 949 }, { start: 20, end: 59 }]
    expect(spans(exonsIn(exons, 880, 200))).toEqual([{ from: 20, to: 180, exons: [{ from: 20, to: 70 }, { from: 140, to: 180 }], ends: [false, false], bases: 90 }])
  })

  it('an exon that is itself across the origin is one exon where the stretch holds it whole', () => {
    // the exon 960..9 (as the readers give join(961..1000,1..10,101..120): ONE exon with end < start) and 100..119 is another exon; the stretch is 940..139
    const exons = [{ start: 960, end: 9 }, { start: 100, end: 119 }]
    expect(spans(exonsIn(exons, 940, 200))).toEqual([{ from: 20, to: 180, exons: [{ from: 20, to: 70 }, { from: 160, to: 180 }], ends: [false, false], bases: 70 }])
  })

  it('an exon across the origin is cut at the edge of a stretch that begins inside it, and keeps its bases on the other side of the origin', () => {
    // the exon 960..9 (50 bases); the stretch begins at base 980 (20 bases of the exon before the origin, 10 after it) and is 100 bases long
    const exons = [{ start: 960, end: 9 }, { start: 40, end: 59 }]
    expect(spans(exonsIn(exons, 980, 100))).toEqual([{ from: 0, to: 80, exons: [{ from: 0, to: 30 }, { from: 60, to: 80 }], ends: [true, false], bases: 70 }])
  })

  it('exons that touch stay two exons, as the file lists them', () => {
    const touching = exonsIn([{ start: 100, end: 149 }, { start: 150, end: 199 }, { start: 300, end: 349 }], 0, 500)
    expect(touching.map((j) => j.exons)).toEqual([[{ from: 100, to: 150 }, { from: 150, to: 200 }, { from: 300, to: 350 }]])
  })

  it('a stretch over the whole circle: both pieces of an annotation over the whole circle, each with the exons it holds', () => {
    // the annotation goes round the whole circle (begins at 120, ends at 119): exons 120..139 and 600..649; the stretch is 100..199
    const exons = [{ start: 120, end: 139 }, { start: 600, end: 649 }]
    const pieces = annotationPieces(120, 119, 100, 100, N)
    expect(pieces).toHaveLength(2)
    const r = joinedAnnotationPieces(pieces, exons, 100, 100, N)
    // the beginning (from base 120 on) holds the first exon, the end (bases 100..119) holds none of them
    expect(spans(r)).toEqual([{ from: 20, to: 40, exons: [{ from: 20, to: 40 }], ends: [false, true], bases: 70 }])
  })
})

// A model that shares nothing with the function: it walks the bases one by one.
describe('against a model that walks the bases one by one', () => {
  const rnd = (seed: number) => {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6d2b79f5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  it('finds the same bases of the exons inside the stretch, in the same runs, for 3000 random annotations, stretches and circles', () => {
    const next = rnd(20261128)
    const between = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1))
    let compared = 0
    let withIntronOnly = 0
    for (let k = 0; k < 3000; k++) {
      const n = between(60, 240)
      // 2 to 4 exons one after the other round the circle from a random first base, with introns between them, the whole annotation shorter than the circle
      const count = between(2, 4)
      let at = between(0, n - 1)
      const exons: { start: number; end: number }[] = []
      let used = 0
      for (let i = 0; i < count; i++) {
        const len = between(3, Math.max(3, Math.floor((n - used) / (count * 2))))
        const gap = i === 0 ? 0 : between(2, 12)
        if (used + gap + len + 4 > n) break
        at += gap
        exons.push({ start: at % n, end: (at + len - 1) % n })
        at += len
        used += gap + len
      }
      if (exons.length < 2) continue
      const listed = exons // an exon that crosses the origin is ONE exon with end < start, as the readers give it
      const stretchLength = between(1, n)
      const stretchStart = between(0, n - 1)
      const first = exons[0].start
      const last = exons[exons.length - 1].end
      const result = joinedAnnotationPieces(annotationPieces(first, last, stretchStart, stretchLength, n), listed, stretchStart, stretchLength, n)

      // the model: which offsets of the stretch carry a base of an exon
      const carried = new Set<number>()
      let totalBases = 0
      for (const e of exons) {
        const len = e.end >= e.start ? e.end - e.start + 1 : n - e.start + e.end + 1
        totalBases += len
        for (let i = 0; i < len; i++) {
          const off = (((e.start + i) % n) - stretchStart + n) % n
          if (off < stretchLength) carried.add(off)
        }
      }
      const got = new Set<number>()
      for (const j of result) {
        expect(j.bases).toBe(totalBases)
        for (const e of j.exons) for (let o = e.from; o < e.to; o++) got.add(o)
        // ascending, none touching the next, the piece runs from its first exon to its last
        j.exons.forEach((e, i) => {
          expect(e.from).toBeLessThan(e.to)
          if (i > 0) expect(e.from).toBeGreaterThan(j.exons[i - 1].to)
        })
        expect(j.from).toBe(j.exons[0].from)
        expect(j.to).toBe(j.exons[j.exons.length - 1].to)
        const outer: AnnotationPiece = j.piece
        for (const e of j.exons) {
          expect(e.from).toBeGreaterThanOrEqual(outer.from)
          expect(e.to).toBeLessThanOrEqual(outer.to)
        }
      }
      expect([...got].sort((a, b) => a - b)).toEqual([...carried].sort((a, b) => a - b))
      if (!carried.size) withIntronOnly++
      compared++
    }
    expect(compared, 'the model compared annotations').toBeGreaterThan(2500)
    expect(withIntronOnly, 'some of the stretches lay in an intron or outside the annotation').toBeGreaterThan(50)
  })
})
