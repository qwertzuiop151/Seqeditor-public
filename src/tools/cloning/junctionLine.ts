// One junction as one line for the embedded sequence view: the end of the PCR product on the left of the junction, N between, the end of the
// PCR product on the right, in the sequence they have as products (tails included). Each oligo is drawn from its 5' end as far as its tail and
// the first ANNEAL_SHOWN bases of its annealing part reach, NOT over its whole length (an oligo of 106 nt with a tail of 18 is drawn 28 nt long, whatever
// the plan prescribes; its whole length and bases are in the oligo table and in the note of its bar), and cut into what its stretches are for
// (recognition site, overhang or overlap, the part that anneals; the clamp and the spacer are not drawn), so that the two ends that
// complement each other can be read next to each other and the enzyme's cut sites, drawn by the view itself, fall where they should.
// Pure: the view that shows it is EmbeddedSequenceView.
import { revComp } from '../../util/dna'
import { APPEARANCE_PALETTE } from '../../editor/appearance'
import type { CloningPlan, DesignedPrimer, Junction } from './cloningTypes'
import { primersOfAmplicon } from './ampliconPrimers'
import { OLIGO_ROLE_COLOR, oligoSegmentLabel, oligoSegments, oligoTailNote, pairedBases, pairedBasesOfTheOwnPart, type OligoSegment } from './cloningViewModel'

/** The N between the two ends. */
export const JUNCTION_GAP = 10
/** The letter size of the Custom cloning window: its own and fixed, whatever the app-wide size is (02.11.2026: 15; the maps work at 7). */
export const CLONING_CHAR_WIDTH = 15

/** Bases of the annealing part shown behind the tail: enough to see where the tail ends and the oligo begins to pair, short enough for one row. */
const ANNEAL_SHOWN = 10

/** The colour of the stretch of an oligo that pairs with the template. */
const ANNEAL_COLOR = '#d6dbe6'

/**
 * The part of the user's list that holds the base at `coord` of the construct (a circle: the coordinate is taken modulo its length), or null where no part says. A molecule that carries short parts is
 * made of several of them (`members`): the base belongs to the one whose stretch of the construct it lies in, not to the molecule's name.
 */
function partNameAt(plan: CloningPlan, coord: number): string | null {
  const last = plan.parts[plan.parts.length - 1]
  if (!last) return null
  const total = last.start + last.length
  const c = ((coord % total) + total) % total
  for (const span of plan.parts) {
    const members = span.members ?? [{ name: span.name, start: span.start, length: span.length }]
    for (const m of members) if (c >= m.start && c < m.start + m.length) return m.name
  }
  return null
}

export interface JunctionFeature {
  id: string
  name: string
  type: string
  /** 0-based inclusive, in the line. */
  start: number
  end: number
  strand: 1 | -1
  forward: boolean
  color: string
  arrowheadType: 'TOP' | 'BOTTOM' | 'BOTH' | 'NONE'
  notes?: Record<string, string[]>
}

export interface JunctionLine {
  name: string
  sequence: string
  circular: false
  features: Record<string, JunctionFeature>
  /** The enzyme of the junction (Type IIS), whose cut sites the view shows; none for an overlap. */
  enzyme?: string
  /** Whether a stretch of the construct's own bases is drawn on it (named after its part or "native"): the window then explains it once (OWN_BASES_LEGEND). */
  ownBases: boolean
  /**
   * The oligo each primer bar was drawn from, by the id of the bar. A bar stands for the oligo of the plan it was drawn from and for no other: the names are the user's and two oligos of
   * a plan may carry one (ampliconPrimers.ts), so whoever copies or renames a bar takes the oligo from here, never from the plan by the bar's name.
   */
  oligoOfBar: Record<string, DesignedPrimer>
}

type JunctionLineResult = { ok: true; line: JunctionLine } | { ok: false; reason: string }

/**
 * The oligo whose drawing is exactly the range `sel` (a primer clicked on the line selects its whole stretch), or null. A line draws only the 5' part of each oligo, so the bases of that
 * stretch are NOT the oligo: whoever copies a clicked primer has to be handed the whole oligo of the plan, and the one this bar was drawn from, not one that carries the same name.
 */
export function primerAtRange(line: JunctionLine, sel: { start: number; end: number }): DesignedPrimer | null {
  const hit = Object.values(line.features).find((f) => f.type === 'PCR_primer' && f.start === sel.start && f.end === sel.end)
  return hit ? (line.oligoOfBar[hit.id] ?? null) : null
}

/**
 * The oligo that a double-clicked bar of a junction line stands for, when it can be renamed: a primer bar, and an oligo the plan designed. An oligo that is one of the lab's tables keeps the
 * name it has there, and so does one that the chosen list holds (`heldByList`: its name is the list's, primerNames.ts), and a stretch of an oligo (site, overhang, annealed) is no oligo. It is the
 * oligo the bar was drawn from (`oligoOfBar`), whatever other oligos carry its name.
 */
export function renamableOligoOfBar(line: JunctionLine, bar: { id: string; type: string }, heldByList: (sequence: string) => boolean): DesignedPrimer | null {
  if (bar.type !== 'PCR_primer') return null
  const oligo = line.oligoOfBar[bar.id]
  return oligo && !oligo.existing && !heldByList(oligo.sequence) ? oligo : null
}

type Amplicon = CloningPlan['amplicons'][number]

/**
 * The PCR product that stands at one side of a junction. The molecule on that side is a PCR product itself (a part, or an arc that a PCR made again), and it is found by its name; or it is an arc of parts that a Type IIS
 * reaction joined earlier (a Type IIS + Gibson plan, 04.12.2026): the arc is no PCR product, its parts are, all of one tube, and the arc is named after them in the order of the chain (`arcMolecule`: "C + A"). What stands at the
 * junction then is the end of the PCR product of the part of the arc that lies there: the last one where the arc is on the left of the junction, the first where it is on the right. The outer ends of an arc are the ends of
 * those products, with the tails of their outer primers: no Type IIS reaction cuts there.
 */
function productAtJunction(plan: CloningPlan, name: string, side: 'left' | 'right'): { amplicon: Amplicon; ofArc: boolean } | null {
  const own = plan.amplicons.find((a) => a.name === name)
  if (own) return { amplicon: own, ofArc: false }
  const byTube = new Map<string, Amplicon[]>()
  for (const a of plan.amplicons) if (a.stage === 1) byTube.set(a.tube, [...(byTube.get(a.tube) ?? []), a])
  for (const members of byTube.values()) {
    if (members.length > 1 && members.map((m) => m.name).join(' + ') === name) return { amplicon: members[side === 'left' ? members.length - 1 : 0], ofArc: true }
  }
  return null
}

export function junctionLine(plan: CloningPlan, j: Junction, binding: Map<string, number>): JunctionLineResult {
  const atLeft = productAtJunction(plan, j.leftPart, 'left')
  const atRight = productAtJunction(plan, j.rightPart, 'right')
  if (!atLeft || !atRight) return { ok: false, reason: 'No PCR product ends here: this junction forms inside a reaction (see Steps).' }
  const left = atLeft.amplicon
  const right = atRight.amplicon
  // the two oligos of the junction as the products say they are (two oligos may carry one name: ampliconPrimers.ts)
  const rev = primersOfAmplicon(plan, left).reverse
  const fwd = primersOfAmplicon(plan, right).forward
  if (!rev || !fwd) return { ok: false, reason: 'The oligos of this junction are not part of the plan.' }
  const la = left.sequence.toUpperCase()
  const ra = right.sequence.toUpperCase()
  const revTop = revComp(rev.sequence.toUpperCase())
  const fwdSeq = fwd.sequence.toUpperCase()
  if (!la.endsWith(revTop)) return { ok: false, reason: `${rev.name} is not at the end of the PCR product ${left.name}.` }
  if (!ra.startsWith(fwdSeq)) return { ok: false, reason: `${fwd.name} is not at the start of the PCR product ${right.name}.` }

  // each end is the 5' part of its oligo: the tail and the first bases of the annealing part (the oligo is named whole, its sequence is in the note)
  // an overlap is the start of the part on the right of the junction, so that end shows at least the whole overlap
  const shownOf = (p: DesignedPrimer) => Math.min(p.sequence.length, Math.max(p.tail.length + ANNEAL_SHOWN, j.kind === 'overlap' ? j.sequence.length + 4 : 0))
  const leftShown = shownOf(rev)
  const rightShown = shownOf(fwd)
  const leftEnd = la.slice(la.length - leftShown)
  const rightEnd = ra.slice(0, rightShown)
  const rightAt = leftEnd.length + JUNCTION_GAP
  // the enzyme of the tube of an arc's part is the enzyme of the junctions inside the arc: an overlap between arcs has none to tick
  const enzyme = j.enzyme ?? (atLeft.ofArc || atRight.ofArc ? undefined : left.enzyme ?? right.enzyme)

  const features: Record<string, JunctionFeature> = {}
  const oligoOfBar: Record<string, DesignedPrimer> = {}
  let ownBases = false
  let k = 0
  const add = (f: Omit<JunctionFeature, 'id' | 'forward'>): string => {
    const id = `junction-${k++}`
    features[id] = { ...f, id, forward: f.strand === 1 }
    return id
  }
  // The bases after the overhang are the construct's own: those of a reverse oligo are the ones in front of the overhang (start - 1, start - 2, ...), those of a forward oligo the ones behind it. Each is
  // named after the part of the list that holds it, so that a short part the molecule carries is called by its own name and not by the name of the neighbour on the other side of the junction (29.11.2026:
  // 16 nt of a carried EGFP-C were drawn as "Promoter, 16 nt"). `own` and `neighbour` stand where no part says.
  const tailPieces = (len: number, after: number, binds: boolean, strand: 1 | -1, own: string, neighbour: string) => {
    const pieces: { len: number; origin: string | undefined }[] = []
    for (let k = 0; k < len; k++) {
      const coord = strand === -1 ? j.start - 1 - (after + k) : j.start + j.sequence.length + after + k
      const origin = partNameAt(plan, coord) ?? (binds ? own : neighbour)
      const last = pieces[pieces.length - 1]
      if (last && last.origin === origin) last.len++
      else pieces.push({ len: 1, origin })
    }
    return pieces
  }
  // the oligo as far as it is shown, in the colour the app gives a forward / reverse primer, then its stretches by what they are for
  // `own` is the part this oligo anneals to, `neighbour` the part on the other side of the junction: the bases of a "tail" stretch are the construct's own, and the label says whose
  const draw = (p: DesignedPrimer, footprintAt: number, strand: 1 | -1, n: number, own: string, neighbour: string) => {
    const barId = add({
      name: p.name,
      type: 'PCR_primer',
      start: footprintAt,
      end: footprintAt + n - 1,
      strand,
      color: strand === 1 ? APPEARANCE_PALETTE.primerForward : APPEARANCE_PALETTE.primerReverse,
      // one arrowhead, at the 3' end: to the right for a forward oligo, to the left for a reverse one (an oligo has one direction)
      arrowheadType: strand === 1 ? 'TOP' : 'BOTTOM',
      notes: { note: [`${p.sequence.length} nt, 5' to 3': ${p.sequence.toUpperCase()}`] },
    })
    oligoOfBar[barId] = p
    // runs of one role are one stretch here, whether or not all of their bases pair with the template (the oligo list shows that in bold); a "tail" is cut where the pairing begins,
    // because its two halves come from two parts (the bases that pair from the oligo's own part, the bases beyond them from the neighbour)
    const stretches: OligoSegment[] = []
    // what pairs and belongs to the oligo's own part: a base beyond it that matches the template by chance is the other part's base, drawn as that part's and not as "annealed" (03.12.2026)
    const measured = oligoSegments(p, enzyme, pairedBases(binding, p))
    const withSite = measured.some((w) => w.role === 'site')
    const tailLength = measured.filter((w) => w.role === 'tail').reduce((t, w) => t + w.text.length, 0)
    // the construct base the annealing part starts at, and the bases beyond it (toward the overhang): upward on a reverse oligo's side, downward on a forward one's
    const firstAnnealed = strand === -1 ? j.start - 1 - tailLength : j.start + j.sequence.length + tailLength
    const paired = withSite
      ? pairedBasesOfTheOwnPart(pairedBases(binding, p), p.annealing.length, partNameAt(plan, firstAnnealed) ?? undefined, (e) => partNameAt(plan, strand === -1 ? firstAnnealed + e + 1 : firstAnnealed - e - 1) ?? undefined)
      : pairedBases(binding, p)
    const whole = paired === pairedBases(binding, p) ? measured : oligoSegments(p, enzyme, paired)
    let seen = 0
    for (const piece of whole) {
      if (seen >= n) break
      const seg = seen + piece.text.length > n ? { ...piece, text: piece.text.slice(0, n - seen) } : piece
      seen += piece.text.length
      const last = stretches[stretches.length - 1]
      if (last && last.role === seg.role && (seg.role !== 'tail' || last.binds === seg.binds)) stretches[stretches.length - 1] = { text: last.text + seg.text, role: seg.role, binds: last.binds || seg.binds }
      else stretches.push(seg)
    }
    let s = 0
    // how many bases of the tail have been drawn after the overhang (a tail is cut where the pairing begins, so it can be two stretches)
    let afterOverhang = 0
    for (const seg of stretches) {
      const len = seg.text.length
      // the clamp and the spacer are not drawn, and the annealing part is drawn from what really pairs (below), not from the design
      if (seg.role !== 'clamp' && seg.role !== 'spacer' && seg.role !== 'template') {
        // where the oligo carries a recognition site, the bases after the overhang are the construct's own bases, and each is named after the part of the list that holds it (`tailPieces`): the part the oligo
        // anneals to, a short part the oligo carries, or the neighbour where the overhang lies inside the neighbour; otherwise they are a carried short part
        const pieces = seg.role === 'tail' && withSite ? tailPieces(len, afterOverhang, seg.binds, strand, own, neighbour) : [{ len, origin: undefined as string | undefined }]
        if (seg.role === 'tail') ownBases = true
        let o = 0
        for (const piece of pieces) {
          // on the top strand a reverse oligo is read the other way round: its 5' end is at the right
          const from = strand === 1 ? footprintAt + s + o : footprintAt + (n - (s + o + piece.len))
          add({
            name: oligoSegmentLabel({ ...seg, text: seg.text.slice(o, o + piece.len) }, enzyme, piece.origin),
            type: 'misc_feature',
            start: from,
            end: from + piece.len - 1,
            strand,
            color: OLIGO_ROLE_COLOR[seg.role],
            arrowheadType: 'NONE',
            ...(seg.role === 'tail' ? { notes: { note: [oligoTailNote(piece.len, piece.origin, seg.binds)] } } : {}),
          })
          o += piece.len
        }
      }
      if (seg.role === 'tail') afterOverhang += len
      s += len
    }
    // The bases of the oligo that really pair with the template, from its 3' end back: the annealing part the design chose plus the native bases of
    // the tail (a window of the junction inside this part is read off the part, so its bases pair too). Where nothing of it is shown, nothing is drawn.
    const a = Math.max(0, p.sequence.length - paired)
    if (a < n) {
      add({
        name: 'annealed',
        type: 'misc_feature',
        start: strand === 1 ? footprintAt + a : footprintAt,
        end: strand === 1 ? footprintAt + n - 1 : footprintAt + (n - 1 - a),
        strand,
        color: ANNEAL_COLOR,
        arrowheadType: 'NONE',
        notes: { note: [`${paired} nt of ${p.name} pair with the template`] },
      })
    }
  }
  // the stretches an oligo carries are named after the parts they come from: the parts that stand at the junction (an arc is named by its parts, the oligo belongs to the one at the end)
  draw(rev, 0, -1, leftShown, left.name, right.name)
  draw(fwd, rightAt, 1, rightShown, right.name, left.name)

  return {
    ok: true,
    line: { name: `${j.leftPart} | ${j.rightPart}`, sequence: leftEnd + 'N'.repeat(JUNCTION_GAP) + rightEnd, circular: false, features, enzyme, ownBases, oligoOfBar },
  }
}
