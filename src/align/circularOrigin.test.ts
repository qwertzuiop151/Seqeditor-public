// A plasmid has no first base, and the two files disagree about where it is.
//
// This is pinned separately from the golden master because the two must NOT interfere: every Sanger
// read in the golden master sits inside the reference and has to come out bit-for-bit as before,
// while a whole-plasmid assembly is the case this code exists for. Both directions are asserted.
import { describe, expect, it } from 'vitest'
import { alignReads } from './alignReads'
import { crossesOrigin, cutAlignmentAtOrigin, findCircularOffset, rotate, startMisplacement } from './circularOrigin'
import { reverseComplement } from './semiGlobalAffine'

/** A deterministic pseudo-plasmid — no repeats to speak of, so anchors are unambiguous. */
function plasmid(n: number, seed = 7): string {
  let s = seed >>> 0
  let out = ''
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) >>> 0
    out += 'ACGT'[(s >>> 16) & 3]
  }
  return out
}

describe('findCircularOffset', () => {
  const ref = plasmid(3000)

  it('finds where a rotated copy starts', () => {
    const fit = findCircularOffset(ref, rotate(ref, 1234))
    expect(fit).not.toBeNull()
    expect(fit!.startsAt).toBe(1234)
    expect(fit!.rotation).toBe(3000 - 1234)
  })

  it('reports offset 0 for an unrotated copy', () => {
    expect(findCircularOffset(ref, ref)!.startsAt).toBe(0)
  })

  it('locates a short read that sits inside the reference', () => {
    expect(findCircularOffset(ref, ref.slice(500, 900))!.startsAt).toBe(500)
  })

  it('returns null rather than guessing when the read is unrelated', () => {
    expect(findCircularOffset(ref, plasmid(800, 99))).toBeNull()
  })

  it('returns null for a read too short to anchor', () => {
    expect(findCircularOffset(ref, ref.slice(0, 10))).toBeNull()
  })

  it('only reports a crossing when the read would run past the end', () => {
    expect(crossesOrigin({ startsAt: 500, rotation: 0, support: 9 }, 400, 3000)).toBe(false)
    expect(crossesOrigin({ startsAt: 2900, rotation: 0, support: 9 }, 400, 3000)).toBe(true)
  })
})

describe('cutAlignmentAtOrigin', () => {
  // The cut is made AFTER aligning, along the one line where the plasmid itself is cut
  // (issue #106). Reference frame in these fixtures: the alignment was computed against a
  // reference rotated to the read's start, and `refBasesBeforeOrigin` says how many reference bases
  // that frame holds before it wraps.
  it('swaps the two pieces back into reference order', () => {
    //                     rotated ref: CCCC | AAAA   (origin after 4 bases)
    const out = cutAlignmentAtOrigin('CCCCAAAA', 'CCCC----', 4)
    expect(out.refAligned).toBe('AAAACCCC')
    expect(out.queryAligned).toBe('----CCCC')
    // the read's 4 bases all ended up in the trailing piece, so the display order is rotated by 4
    expect(out.rotation).toBe(4)
  })

  it('leaves an alignment that does not wrap alone', () => {
    const out = cutAlignmentAtOrigin('ACGTACGT', '--GTAC--', 0)
    expect(out).toEqual({ refAligned: 'ACGTACGT', queryAligned: '--GTAC--', rotation: 0 })
  })

  it('keeps an insertion sitting ON the seam with the piece before it', () => {
    // The read carries an extra base right at the origin. It was read BEFORE the origin was
    // crossed, so it belongs to the trailing piece — putting it on the other side would move it
    // the whole way across the construct.
    const out = cutAlignmentAtOrigin('CCCC-AAAA', 'CCCCG----', 4)
    expect(out.refAligned).toBe('AAAACCCC-')
    expect(out.queryAligned).toBe('----CCCCG')
    expect(out.rotation).toBe(5)
  })

  it('counts the rotation from the QUERY bases in the trailing piece, not from the anchor', () => {
    // Only two of the four reference bases before the origin are actually covered by the read.
    const out = cutAlignmentAtOrigin('CCCCAAAA', '--CC----', 4)
    expect(out.rotation).toBe(2)
    expect(out.queryAligned).toBe('----' + '--CC')
  })
})

describe('alignReads on a circular reference', () => {
  const ref = plasmid(2400)

  it('a whole-plasmid read cut elsewhere aligns at 100 % (repeat-free reference)', () => {
    // Exactly the pDC011 case in miniature: same molecule, different origin, reverse strand.
    //
    // WHAT THIS DOES NOT COVER, and the name used to imply it did: `plasmid()` is repeat-free, so
    // the UNCUT reverse alignment can never beat the uncut forward one by accident. On a real
    // construct it can — pDC071 rotated by half scored rev 12249.5 vs fwd 11132 — and until
    // 2026-08-18 the orientation was decided before the re-cut, so that read landed at 0.6758
    // identity. The gate for that case needs a real sequence and lives in
    // dev/align-verify/origin-spanning-read-coverage.mjs, which now PASS/FAILs on it.
    const assembly = reverseComplement(rotate(ref, 900))
    const res = alignReads(ref, [{ id: 'a', name: 'assembly', sequence: assembly }])
    const r = res.reads[0]
    expect(res.referenceAligned).toHaveLength(ref.length)
    expect(r.identity).toBe(1)
    expect(r.gaps).toBe(0)
    expect(r.mismatches).toBe(0)
    expect(r.isReversed).toBe(true)
  })

  it('WITHOUT the circular handling the same read is badly wrong — the fault this fixes', () => {
    const assembly = reverseComplement(rotate(ref, 900))
    const res = alignReads(ref, [{ id: 'a', name: 'assembly', sequence: assembly }], {
      circularReference: false,
    })
    expect(res.referenceAligned.length).toBeGreaterThan(ref.length)
    expect(res.reads[0].identity).toBeLessThan(0.8)
  })

  it('baseIndices still name bases of the read AS GIVEN after a re-cut', () => {
    const assembly = reverseComplement(rotate(ref, 900))
    const r = alignReads(ref, [{ id: 'a', name: 'assembly', sequence: assembly }]).reads[0]
    const COMP: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G' }
    const displayed = r.alignedSeq.replace(/-/g, '')
    for (let k = 0; k < displayed.length; k++) {
      const src = assembly[r.baseIndices[k]]
      expect(displayed[k]).toBe(r.isReversed ? COMP[src] : src)
    }
  })

  it('reports no insertions when the read fits', () => {
    const res = alignReads(ref, [{ id: 'a', name: 'a', sequence: reverseComplement(rotate(ref, 900)) }])
    expect(res.insertionColumns).toBe(0)
    expect(res.insertionsAfter).toEqual([])
  })

  it('COUNTS the bases a longer read carries beyond the construct — the pDC0114 case', () => {
    // A map 85 bases shorter than the assembly is a real pair on this machine (pDC0114 vs pDC11_I).
    // The extra bases are genuinely in the read; the window has to say so rather than just draw them.
    const shortMap = ref.slice(0, ref.length - 85)
    const res = alignReads(shortMap, [{ id: 'a', name: 'assembly', sequence: ref }])
    expect(res.insertionColumns).toBeGreaterThan(0)
    expect(res.referenceAligned.length).toBeGreaterThan(shortMap.length)
    // THIS is the case the old wording described: the extra columns really are past the last base.
    expect(res.insertionsAfter.every((p) => p === shortMap.length)).toBe(true)
  })

  it('an insertion in the MIDDLE is reported at its position, not as past the end (#103)', () => {
    // The report: three extra bases in a Sanger run were announced as sitting past the end of
    // a circular construct, "where it repeats the beginning" — which described a whole-plasmid read
    // and made a perfectly ordinary insertion look like a broken aligner.
    const at = 1200
    const read = ref.slice(600, at) + 'GGG' + ref.slice(at, 1800)
    const res = alignReads(ref, [{ id: 'a', name: 'sanger', sequence: read }])
    expect(res.insertionColumns).toBe(3)
    for (const p of res.insertionsAfter) {
      expect(p).toBeGreaterThan(0)
      expect(p).toBeLessThan(ref.length) // NOT past the end
    }
    expect(new Set(res.insertionsAfter)).toEqual(new Set([at]))
  })

  it('a read sitting INSIDE the reference is left exactly as it was', () => {
    const inside = ref.slice(400, 1400)
    const withCircular = alignReads(ref, [{ id: 'i', name: 'inside', sequence: inside }])
    const without = alignReads(ref, [{ id: 'i', name: 'inside', sequence: inside }], {
      circularReference: false,
    })
    expect(withCircular.referenceAligned).toBe(without.referenceAligned)
    expect(withCircular.reads[0].alignedSeq).toBe(without.reads[0].alignedSeq)
    expect(withCircular.reads[0].baseIndices).toEqual(without.reads[0].baseIndices)
  })
})

// issue #145 — the anchor vote misses the start of a whole-plasmid read by an indel near its start
// (every probe past the indel votes one base off), and the cut then turned the read's first base
// into a gap column plus an insertion column at the seam. Reported on pDC131_II; real-data gate:
// dev/align-verify/origin-start-indel-pdc131.mjs.
describe('origin start corrected from the alignment itself (issue #145)', () => {
  it('reads the misplacement off the leading columns', () => {
    expect(startMisplacement('-ACGT', 'CACGT')).toBe(-1)
    expect(startMisplacement('--ACGT', 'GCACGT')).toBe(-2)
    expect(startMisplacement('ACGT', '-CGT')).toBe(1)
    expect(startMisplacement('ACGT', 'ACGT')).toBe(0)
  })

  it('a whole-plasmid read with a deletion right after its start has no pseudo-gap at the seam', () => {
    let x = 12345
    const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    const ref = Array.from({ length: 3000 }, () => 'ACGT'[Math.floor(rnd() * 4)]).join('')
    const start = 1500
    const rotated = ref.slice(start) + ref.slice(0, start)
    const read = rotated.slice(0, 200) + rotated.slice(201) // one real deletion 200 bases in
    const res = alignReads(ref, [{ id: 'r', name: 'r', sequence: read }], { circularReference: true, minSupport: 0 })
    expect(res.referenceAligned.includes('-')).toBe(false) // no insertion column anywhere
    expect(res.reads[0].gaps).toBe(1) // the one real deletion, nothing at the seam
  })
})
