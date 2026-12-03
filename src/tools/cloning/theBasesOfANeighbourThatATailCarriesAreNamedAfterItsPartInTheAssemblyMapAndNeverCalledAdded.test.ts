// Where the overhang of a Type IIS junction lies a few bases inside the neighbouring part, the oligo carries the bases from the overhang on: the last bases of the LEFT part in front of the right product, the
// first bases of the RIGHT part behind the left product. They are the construct's own bases, but the assembly map called them "added" (03.12.2026: a G that was the last base of the left part stood inside
// "16 nt added" and read as a base that lands in the plasmid from nowhere). The map names them after their part, like the stretches of the oligo diagram ("P1, 3 nt"), and calls "added" only
// the clamp, the recognition site and the spacer. The bases are compared with the SEQUENCES OF THE PARTS, not with the planner's bookkeeping.
import { describe, expect, it } from 'vitest'
import { assemblyMapOfPlan, ASSEMBLY_MAP_SPACER } from './assemblyMap'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { randomDna } from './cloningTestSequences'

const parts: CloningPart[] = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, sequence: randomDna(300 + 40 * i, 100 + i, [], 0.5).toUpperCase() }))
const made = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'auto', enzymes: ['BpiI', 'BsaI', 'Esp3I', 'SapI'], candidates: true } })
if (isFailure(made)) throw new Error(made.reason)
const plan: CloningPlan = made
const map = assemblyMapOfPlan(plan, 'map')
const sequenceOf = (name: string) => parts.find((p) => p.name === name)!.sequence

interface Found {
  amplicon: string
  at: 'front' | 'back'
  neighbour: string
  feature: { name: string; start: number; end: number; notes: { note: string[] } }
}

/** Every stretch of the map named after a part that is not the product's own part, at an end of a product. */
function stretches(): Found[] {
  const out: Found[] = []
  let o = 0
  for (const a of plan.amplicons) {
    const own = plan.parts.find((p) => p.id === a.moleculeId)
    if (own) {
      const at = plan.parts.indexOf(own)
      const n = plan.parts.length
      for (const f of map.features) {
        if (f.start < o || f.end > o + a.length - 1) continue
        const m = /^(P\d+), (\d+) nt$/.exec(f.name)
        if (!m || m[1] === own.name) continue
        const front = f.start - o < a.length / 2
        const neighbour = plan.parts[(at + (front ? -1 : 1) + n) % n].name
        out.push({ amplicon: a.name, at: front ? 'front' : 'back', neighbour: m[1] === neighbour ? neighbour : m[1], feature: f as unknown as Found['feature'] })
      }
    }
    o += a.length + ASSEMBLY_MAP_SPACER
  }
  return out
}

describe('the bases a tail carries from the neighbouring part, in the assembly map', () => {
  const found = stretches()

  it('set-up: this plan has such stretches (otherwise the checks below prove nothing)', () => {
    expect(found.length).toBeGreaterThan(0)
  })

  it('names each stretch after the neighbouring part, and its bases ARE the last (front) or the first (behind) bases of that part', () => {
    for (const s of found) {
      const n = s.feature.end - s.feature.start + 1
      expect(s.feature.name, s.amplicon).toBe(`${s.neighbour}, ${n} nt`)
      const bases = map.sequence.slice(s.feature.start, s.feature.end + 1)
      const part = sequenceOf(s.neighbour)
      expect(bases, `${s.amplicon} ${s.at}`).toBe(s.at === 'front' ? part.slice(part.length - n) : part.slice(0, n))
    }
  })

  it('says in its note that they are the construct\'s own bases and not added ones', () => {
    for (const s of found) expect(s.feature.notes.note.join(' '), s.amplicon).toMatch(/bases of the construct itself, not added bases/)
  })

  it('does not call them "added": no "N nt added" bar lies over a base of such a stretch', () => {
    for (const s of found) {
      for (const f of map.features.filter((x) => /^\d+ nt added$/.test(x.name))) {
        const overlap = f.start <= s.feature.end && f.end >= s.feature.start
        expect(overlap, `${f.name} over ${s.feature.name} in ${s.amplicon}`).toBe(false)
      }
    }
  })
})
