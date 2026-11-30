// The parts as the planners read them: the bases cleaned and checked, the short parts a part's primers carry folded into it, what each part is amplified from, and where each lies in
// the construct. Every chemistry (Type IIS, Gibson, both) starts from this.
import { cleanBases, isPureAcgt } from '../../util/dna'
import type { PreparedParts } from './planTubes'
import { plainTpl, tplSlice, type Tpl } from './primerDesign'
import { carriedLabel } from './carryParts'
import type { CloningPart, PartSpan, PlanFailure } from './cloningTypes'

export function prepareParts(input: CloningPart[]): PreparedParts | PlanFailure {
  if (input.length < 2) return { failed: true, reason: 'at least two parts are needed', details: [] }
  const parts: PreparedParts['parts'] = []
  const spans: PartSpan[] = []
  let at = 0
  for (const [i, p] of input.entries()) {
    const seq = cleanBases(p.sequence)
    if (!seq) return { failed: true, reason: `${p.name} has no bases`, details: [] }
    if (!isPureAcgt(seq)) return { failed: true, reason: `${p.name} contains bases other than A, C, G and T`, details: [] }
    // short parts the primers of this part carry, before and behind it
    const carriedLeft = (p.carriedLeft ?? []).map((c) => ({ ...c, sequence: cleanBases(c.sequence) }))
    const carriedRight = (p.carriedRight ?? []).map((c) => ({ ...c, sequence: cleanBases(c.sequence) }))
    const bad = [...carriedLeft, ...carriedRight].find((c) => !c.sequence || !isPureAcgt(c.sequence))
    if (bad) return { failed: true, reason: `${bad.name} has no bases or contains bases other than A, C, G and T`, details: [] }
    const left = carriedLeft.map((c) => c.sequence).join('')
    const right = carriedRight.map((c) => c.sequence).join('')
    let template: PreparedParts['parts'][number]['template']
    // a part that is made from oligos has no template of its own: its PCR (overlap extension) runs on the part as the tiles assemble it, and a duplex has no PCR
    if (p.template && !p.madeBy) {
      // A base other than A, C, G and T somewhere in the template (an N, an IUPAC code) is no reason to refuse it: every primer is matched with exact
      // bases, so such a base matches none and the rest of the template is still read in full. Only the part itself must be unambiguous (checked above).
      const ts = cleanBases(p.template.sequence)
      const t: Tpl = { seq: ts, circular: p.template.circular, offset: p.template.start, length: seq.length }
      if (tplSlice(t, 0, seq.length) !== seq) return { failed: true, reason: `the template of ${p.name} does not carry the part at the given position`, details: [] }
      template = { sequence: ts, circular: p.template.circular, start: p.template.start }
    }
    // an existing oligo is used as it is, so it cannot carry bases it was not made with: a side that carries short parts gets a new primer
    const fixedForward = p.fixedForward && !left ? cleanBases(p.fixedForward) : undefined
    const fixedReverse = p.fixedReverse && !right ? cleanBases(p.fixedReverse) : undefined
    // the same for the plain primers of an end (Gibson): the oligo is the part's own bases, so a side that carries short parts needs a primer that carries them
    const plainForward = p.plainForward && !left ? cleanBases(p.plainForward) : undefined
    const plainReverse = p.plainReverse && !right ? cleanBases(p.plainReverse) : undefined
    if ([fixedForward, fixedReverse, plainForward, plainReverse].some((o) => o && !isPureAcgt(o))) return { failed: true, reason: `an oligo given for ${p.name} contains bases other than A, C, G and T`, details: [] }
    const full = left + seq + right
    const name = carriedLeft.length || carriedRight.length ? [...carriedLeft.map(carriedLabel), p.name, ...carriedRight.map(carriedLabel)].join(' + ') : p.name
    const members: NonNullable<PartSpan['members']> = []
    let cursor = at
    // a piece of a part carried half on each neighbour says where it starts in its part and how long the part is (PartSpan.members)
    const carriedMember = (c: (typeof carriedLeft)[number]): NonNullable<PartSpan['members']>[number] => ({ id: c.id, name: c.name, start: cursor, length: c.sequence.length, carried: true, ...(c.piece ? { from: c.piece.from, whole: c.piece.whole } : {}) })
    for (const c of carriedLeft) {
      members.push(carriedMember(c))
      cursor += c.sequence.length
    }
    members.push({ id: p.id, name: p.name, start: cursor, length: seq.length, carried: false })
    cursor += seq.length
    for (const c of carriedRight) {
      members.push(carriedMember(c))
      cursor += c.sequence.length
    }
    parts.push({ id: p.id, name, sequence: full, lo: left.length, hi: left.length + seq.length, template, madeBy: p.madeBy, fixedForward, fixedReverse, fixedForwardName: p.fixedForwardName, fixedReverseName: p.fixedReverseName, plainForward, plainReverse, plainForwardName: p.plainForwardName, plainReverseName: p.plainReverseName })
    spans.push({ index: i, id: p.id, name, start: at, length: full.length, members })
    at += full.length
  }
  const ids = parts.map((p) => p.id)
  if (new Set(ids).size !== ids.length) return { failed: true, reason: 'two parts have the same id', details: [] }
  return { parts, spans, target: parts.map((p) => p.sequence).join('') }
}

/** What a part is amplified from, as a template the primer design reads: its source when given, else the part itself. */
export function partTpl(prepared: PreparedParts, i: number): Tpl {
  const p = prepared.parts[i]
  // the molecule is the part plus the short parts its primers carry; only the bases from `lo` to `hi` are on the template
  if (p.lo === 0 && p.hi === p.sequence.length) return p.template ? { seq: p.template.sequence, circular: p.template.circular, offset: p.template.start, length: p.sequence.length } : plainTpl(p.sequence)
  return p.template
    ? { seq: p.template.sequence, circular: p.template.circular, offset: p.template.start - p.lo, length: p.sequence.length, lo: p.lo, hi: p.hi }
    : { seq: p.sequence.slice(p.lo, p.hi), circular: false, offset: -p.lo, length: p.sequence.length, lo: p.lo, hi: p.hi }
}

/** The bases a molecule's primers carry in front of and behind its template part ('' where it carries none, and for an arc made by an earlier reaction). */
export function carryOf(prepared: PreparedParts, id: string): { left: string; right: string } {
  const p = prepared.parts.find((x) => x.id === id)
  return p ? { left: p.sequence.slice(0, p.lo), right: p.sequence.slice(p.hi) } : { left: '', right: '' }
}
