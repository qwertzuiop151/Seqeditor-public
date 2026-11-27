// issue #111 — "annotate primers should not add primers already present in the map".
//
// There WAS a duplicate guard. It read the `.primers` bucket alone, which is the same blindness that
// made "Remove incomplete" look broken in #92: `primer_bind` parses into `.primers`, while
// `PCR_primer` — the type this very function writes, and the one SeqBuilder and SnapGene use — comes
// back in `.features` after a save and reopen. So on any construct loaded from disk the guard saw an
// empty set and annotated the whole table on top of what was already drawn.
//
// The store half is not testable without OVE, so the decision lives in `hitsNotOnMap` and this pins
// it: both buckets, both spellings of "which way does it point", and the negative case — a construct
// that genuinely has none of them must still get all of them.
import { describe, expect, it } from 'vitest'
import { annotateButtonState, classifyHits, hitsNotOnMap } from './annotatePrimersDedupe'
import { collectAnnotations } from './incompletePrimers'
import type { OligoHit } from './oligoMatch'

const hit = (name: string, start: number, end: number, forward = true): OligoHit =>
  ({ name, start, end, forward, strand: forward ? 1 : -1 }) as OligoHit

const HITS = [hit('KFI556', 100, 119), hit('KFI557', 400, 421, false), hit('KFI558', 900, 919)]

describe('hitsNotOnMap', () => {
  it('adds everything to a construct that carries no primers', () => {
    expect(hitsNotOnMap(HITS, [])).toEqual(HITS)
  })

  it('skips a primer sitting in the FEATURES bucket — the reopened-file case', () => {
    // What a saved-and-reopened construct looks like: our own PCR_primer annotations parse back in
    // as features, with `forward` rather than `strand`.
    const seqData = {
      primers: {},
      features: {
        f1: { id: 'f1', name: 'KFI556', type: 'PCR_primer', start: 100, end: 119, forward: true },
      },
    }
    const fresh = hitsNotOnMap(HITS, collectAnnotations(seqData))
    expect(fresh.map((h) => h.name)).toEqual(['KFI557', 'KFI558'])
  })

  it('skips a primer sitting in the PRIMERS bucket', () => {
    const seqData = {
      primers: { p1: { id: 'p1', name: 'KFI557', type: 'primer_bind', start: 400, end: 421, forward: false } },
      features: {},
    }
    expect(hitsNotOnMap(HITS, collectAnnotations(seqData)).map((h) => h.name)).toEqual(['KFI556', 'KFI558'])
  })

  it('skips the same SITE annotated under another name', () => {
    // The same oligo, drawn by SnapGene under its own label. It is the same primer on the map.
    const seqData = {
      primers: {},
      features: { f1: { id: 'f1', name: 'M13 fwd', type: 'primer_bind', start: 900, end: 919, forward: true } },
    }
    expect(hitsNotOnMap(HITS, collectAnnotations(seqData)).map((h) => h.name)).toEqual(['KFI556', 'KFI557'])
  })

  it('does NOT treat a non-primer annotation on the same span as a primer already being there', () => {
    const seqData = {
      primers: {},
      features: { f1: { id: 'f1', name: 'lacZ', type: 'CDS', start: 100, end: 119, forward: true } },
    }
    expect(hitsNotOnMap(HITS, collectAnnotations(seqData))).toHaveLength(3)
  })

  it('keeps a hit on the OTHER strand at the same position', () => {
    const seqData = {
      primers: {},
      features: { f1: { id: 'f1', name: 'KFI556', type: 'PCR_primer', start: 100, end: 119, forward: false } },
    }
    expect(hitsNotOnMap(HITS, collectAnnotations(seqData)).map((h) => h.name)).toEqual([
      'KFI556',
      'KFI557',
      'KFI558',
    ])
  })

  it('de-duplicates the hits against each other', () => {
    expect(hitsNotOnMap([hit('KFI556', 100, 119), hit('KFI556', 100, 119)], [])).toHaveLength(1)
  })
})

// TWO OLIGOS CAN SHARE A SEQUENCE AND STILL BE TWO OLIGOS (reported 07.09.2026: a primer ordered a
// second time gets a second number). Measured on the real tables: 16 of 2100 distinct sequences
// carry two names, always exactly two. v2.3.2 merged them into ONE annotation labelled "A / B";
// 09.10.2026 overturned that: both have to be entered separately. The merge
// assertions are INVERTED here rather than deleted, so the merge cannot come back.
describe('two oligo names on one site', () => {
  it('writes ONE ANNOTATION PER NAME, never a combined "A / B" label', () => {
    const { fresh } = classifyHits([hit('oJF224_NpmA_R_Gi', 100, 141), hit('oJF1960', 100, 141)], [])
    expect(fresh.map((h) => h.name)).toEqual(['oJF224_NpmA_R_Gi', 'oJF1960'])
    expect(fresh.every((h) => !h.name.includes(' / '))).toBe(true)
  })

  it('writes two names that sit on different sites, too', () => {
    const { fresh } = classifyHits([hit('oJF224_NpmA_R_Gi', 100, 141), hit('oJF1960', 300, 341)], [])
    expect(fresh).toHaveLength(2)
  })

  it('still writes one annotation when the SAME name is matched twice', () => {
    const { fresh } = classifyHits([hit('KFI556', 100, 119), hit('KFI556', 100, 119)], [])
    expect(fresh).toHaveLength(1)
  })

  it('writes the second oligo beside a SIBLING drawn by an earlier run', () => {
    // oJF224 is on the map (an earlier run), the table also holds oJF1960 for the same site.
    const seqData = { primers: { p1: { id: 'p1', name: 'oJF224_NpmA_R_Gi', start: 100, end: 141, strand: 1, type: 'primer_bind' } } }
    const c = classifyHits([hit('oJF224_NpmA_R_Gi', 100, 141), hit('oJF1960', 100, 141)], collectAnnotations(seqData))
    expect(c.alreadyThere.map((h) => h.name)).toEqual(['oJF224_NpmA_R_Gi'])
    expect(c.fresh.map((h) => h.name)).toEqual(['oJF1960'])
    expect(c.underOtherName).toHaveLength(0)
  })

  it('reports a site drawn under a FOREIGN label (no oligo of the table) rather than writing it', () => {
    const seqData = { primers: { p1: { id: 'p1', name: 'M13 fwd', start: 100, end: 141, strand: 1, type: 'primer_bind' } } }
    const c = classifyHits([hit('oJF1960', 100, 141)], collectAnnotations(seqData))
    expect(c.fresh).toHaveLength(0)
    expect(c.alreadyThere).toHaveLength(0)
    expect(c.underOtherName).toHaveLength(1)
    expect(c.underOtherName[0].hit.name).toBe('oJF1960')
    expect(c.underOtherName[0].drawnAs).toEqual(['M13 fwd'])
  })

  it('separates "the table was re-run" from "the site has another name"', () => {
    const seqData = { primers: { p1: { id: 'p1', name: 'KFI556', start: 100, end: 119, strand: 1, type: 'primer_bind' } } }
    const c = classifyHits([hit('KFI556', 100, 119)], collectAnnotations(seqData))
    expect(c.alreadyThere.map((h) => h.name)).toEqual(['KFI556'])
    expect(c.underOtherName).toHaveLength(0)
  })
})

// issue #197: "why is it sometimes blocked to annotate primers?" An oligo picked by its name, not on
// the map, could not be annotated: its site was drawn under another name, the button was disabled
// and the sentence naming both names sat in a toast behind that button. Measured on two pDC138
// maps with the lab lists: oJF482_1155_RBsq, site drawn as oJFB058.
describe('an oligo picked by its name (issue #197)', () => {
  const drawnAsOther = collectAnnotations({ primers: { p1: { id: 'p1', name: 'oJFB058', start: 3712, end: 3732, strand: 1, type: 'primer_bind' } } })
  const picked = [hit('oJF482_1155_RBsq', 3712, 3732)]

  it('is written beside a site that carries another name', () => {
    const c = classifyHits(picked, drawnAsOther, { chosenByName: true })
    expect(c.fresh.map((h) => h.name)).toEqual(['oJF482_1155_RBsq'])
    expect(c.underOtherName).toHaveLength(0)
  })

  it('is still held back in the whole-table run (the control: the site rule did not go away)', () => {
    const c = classifyHits(picked, drawnAsOther)
    expect(c.fresh).toHaveLength(0)
    expect(c.underOtherName.map((u) => u.drawnAs)).toEqual([['oJFB058']])
  })

  it('is not written a second time under its own name', () => {
    const own = collectAnnotations({ primers: { p1: { id: 'p1', name: 'oJF482_1155_RBsq', start: 3712, end: 3732, strand: 1, type: 'primer_bind' } } })
    const c = classifyHits(picked, own, { chosenByName: true })
    expect(c.fresh).toHaveLength(0)
    expect(c.alreadyThere).toHaveLength(1)
  })

  it('does not depend on a sibling that the filter took off the screen', () => {
    // GUS5tel: oDC046 binds where oDC151 is drawn. With the whole table on screen oDC151 is a
    // sibling and oDC046 is written; filtered to oDC046 alone the sibling was gone and it was not.
    const drawn = collectAnnotations({ primers: { p1: { id: 'p1', name: 'oDC151', start: 500, end: 521, strand: 1, type: 'primer_bind' } } })
    const whole = classifyHits([hit('oDC046', 500, 521), hit('oDC151', 500, 521)], drawn)
    expect(whole.fresh.map((h) => h.name)).toEqual(['oDC046'])
    const alone = classifyHits([hit('oDC046', 500, 521)], drawn, { chosenByName: true })
    expect(alone.fresh.map((h) => h.name)).toEqual(['oDC046'])
  })
})

describe('annotateButtonState: a disabled Annotate button always states its condition (issue #197)', () => {
  const drawnAsOther = collectAnnotations({ primers: { p1: { id: 'p1', name: 'oJFB058', start: 3712, end: 3732, strand: 1, type: 'primer_bind' } } })
  const base = { onMap: [] as ReturnType<typeof collectAnnotations>, chosenByName: false, reading: false, unreadable: [] as string[], tableCount: 1, activeTableCount: 1, oligoCount: 200, allHitCount: 0, inSelection: false }

  it('can be pressed, without a reason, when something is written', () => {
    const s = annotateButtonState({ ...base, hits: HITS, allHitCount: 3 })
    expect(s).toEqual({ toWrite: 3, label: 'Annotate 3 primers', reason: undefined })
  })

  it('the reported case: the picked oligo is offered, and the whole-table run names both names', () => {
    const hits = [hit('oJF482_1155_RBsq', 3712, 3732)]
    const pickedState = annotateButtonState({ ...base, hits, onMap: drawnAsOther, chosenByName: true, allHitCount: 34 })
    expect(pickedState.reason).toBeUndefined()
    expect(pickedState.label).toBe('Annotate 1 primer')
    const wholeTable = annotateButtonState({ ...base, hits, onMap: drawnAsOther, allHitCount: 1 })
    expect(wholeTable.toWrite).toBe(0)
    expect(wholeTable.label).toBe('Annotated under another name')
    expect(wholeTable.reason).toContain('oJF482_1155_RBsq = oJFB058')
    // never the sentence that was shown before: the primer is NOT annotated
    expect(wholeTable.reason).not.toMatch(/^All \d+ primers are already annotated/)
  })

  it('is not held back while a table is added or the set rescanned (there is no busy input any more)', () => {
    // until 2.16.60 `busy` disabled the button with rows on screen, for as long as a rescan ran
    expect(Object.keys(base)).not.toContain('busy')
    expect(annotateButtonState({ ...base, hits: HITS, allHitCount: 3, reading: true }).reason).toBeUndefined()
  })

  it('names the condition of every other disabled state, each one differently', () => {
    const own = collectAnnotations({ primers: { p1: { id: 'p1', name: 'KFI556', start: 100, end: 119, strand: 1, type: 'primer_bind' } } })
    const states = [
      annotateButtonState({ ...base, hits: [hit('KFI556', 100, 119)], onMap: own, allHitCount: 1 }),
      annotateButtonState({ ...base, hits: [], tableCount: 0, activeTableCount: 0, oligoCount: 0 }),
      annotateButtonState({ ...base, hits: [], oligoCount: 0 }),
      annotateButtonState({ ...base, hits: [], oligoCount: 0, activeTableCount: 0 }),
      annotateButtonState({ ...base, hits: [], oligoCount: 0, reading: true }),
      annotateButtonState({ ...base, hits: [], oligoCount: 0, unreadable: ['oJF_oligo_list.xlsx: The file is not at W:\lists\oJF_oligo_list.xlsx.', 'b.xlsx: x'] }),
      annotateButtonState({ ...base, hits: [], chosenByName: true, allHitCount: 12 }),
      annotateButtonState({ ...base, hits: [], inSelection: true }),
      annotateButtonState({ ...base, hits: [] }),
    ]
    for (const s of states) expect(s.reason, s.label).toBeTruthy()
    expect(new Set(states.map((s) => s.reason)).size).toBe(states.length)
    expect(states.map((s) => s.reason).join(' ')).toContain('oJF_oligo_list.xlsx: The file is not at')
    expect(states.map((s) => s.reason).join(' ')).toContain('(and 1 more)')
    for (const s of states) {
      expect(s.reason).not.toMatch(/[–—]/)
      expect(s.reason).not.toMatch(/\byou(r)?\b/i)
    }
  })
})
