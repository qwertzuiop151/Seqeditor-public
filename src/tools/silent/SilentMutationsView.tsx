// Issue #81 — the silent-mutations window.
//
// The output is deliberately a list of MINIMAL EDITS, not a rewritten sequence: "base 1412 G→A,
// BamHI gone, Glu stays Glu" is what a mutagenesis primer gets ordered from. That is the whole
// difference to the codon optimizer, which rewrites a region wholesale.
//
// Every row can be pointed at on the map (the shared selection path, so the caret and keyboard focus
// follow — a project rule) before anything is applied. Applying goes through the confirm service
// (never modify a sequence unasked), and through `replaceRange`, which is
// length-neutral, so features and coordinates survive untouched.
import { Suspense, lazy, useEffect, useMemo, useState, type CSSProperties } from 'react'
import {
  defaultSelection,
  rowKeyOf,
  selectedRowsOf,
  selectedSiteCountOf,
  toggleSelection,
} from './proposalSelection'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import { groupEnzymeNames } from '../../enzymes/isoschizomers'
import AvoidSitesPicker from '../codon/AvoidSitesPicker'
import {
  SILENT_MOTIFS_KEY,
  loadAvoidMotifs,
  saveAvoidMotifs,
  mergeAvoidMotifs,
  resolveAvoidToken,
  type AvoidMotif,
} from '../codon/avoidMotifs'
import { toolRoot, toolHeader, toolBody, toolTable, toolTh, toolTd, toolMuted } from '../toolWindowStyles'
import type { ToolResultApi } from '../toolTypes'
import { formatBp, formatNumber } from '../../util/formatNumber'
import { rangeLength } from '../../util/rangeGeometry'
import {
  describeFrame,
  frameSequence,
  frameVariants,
  isContiguousInConstruct,
  selectionWindowInFrame,
  sitePlusSpan,
  stretchForCodingEdits,
  toConstructBase,
  toConstructPosition,
  type CodingFrame,
} from './readingFrame'
import { CHROME_BORDER, CHROME_INPUT_BG, CHROME_TEXT } from '../../ui/chromeColors'
// issue #118 — the live excerpt of the sequence, the REAL OVE Sequence View, the
// same component the "Enzymes cutting here" dialog embeds. React.lazy because a static import would
// drag the OVE store graph — and `@teselagen/ove/ove.css` — into this tool's module graph, which the
// node test environment cannot parse.
const SelectionSequenceView = lazy(() => import('../../enzymes/SelectionSequenceView'))
import type { PreviewMark } from '../../enzymes/SelectionSequenceView'

import {
  adjustGc,
  applyProposals,
  gcFraction,
  findMotif,
  canIntroduceMotif,
  introduceMotif,
  removeMotif,
  verifyProteinUnchanged,
  type CodingRegion,
  type SilentGoal,
  type SilentProposal,
} from './silentMutation'

export interface SilentPayload {
  /** The WHOLE construct — the coding region is cut out of it per frame, on the right strand. */
  sequence: string
  seqLen: number
  /** What the user selected: the SEARCH range, never the frame. */
  selection: { start: number; end: number }
  /** Coding annotations overlapping the selection; the first is the default. */
  frames: CodingFrame[]
  docTitle: string
  editorName: string
}

/** The search window of a selection that holds no coding base: no site lies in it. */
const NO_CODING_BASE_SELECTED = { from: Infinity, to: -Infinity }

/** What the window says, and what the disabled Apply buttons give as their reason, once a change went into the construct. */
const STALE_AFTER_APPLY = 'Proposals refer to the sequence before the applied changes. Reopen the module to update.'

/** A proposal plus which motif produced it, so a mixed list stays readable. */
interface Row {
  proposal: SilentProposal
  motifLabel: string
}

const GOALS: { id: SilentGoal; label: string; hint: string }[] = [
  {
    id: 'remove',
    label: 'Remove a site',
    hint: 'Eliminate a recognition site by synonymous substitution.',
  },
  {
    id: 'introduce',
    label: 'Introduce a site',
    hint: 'Create a recognition site by synonymous substitution.',
  },
  {
    id: 'gc',
    label: 'Adjust GC',
    hint: 'Shift the GC content by synonymous substitution.',
  },
]

export default function SilentMutationsView({
  payload,
  api,
}: {
  payload: SilentPayload
  api: ToolResultApi
}) {
  const [goal, setGoal] = useState<SilentGoal>('remove')
  // Its own persisted list — see SILENT_MOTIFS_KEY for why it is not shared with the other two.
  const [motifs, setMotifs] = useState<AvoidMotif[]>(() => loadAvoidMotifs(undefined, SILENT_MOTIFS_KEY))
  const [applied, setApplied] = useState(false)

  // WHICH FRAME. From the annotation, never from the selection (#81). The picker exists because an
  // annotation can be wrong or partial — but the DEFAULT is what the file says, and what is in force
  // is written in the header, so a wrong frame is visible rather than assumed.
  const [frameIdx, setFrameIdx] = useState(0)
  const [frameOffset, setFrameOffset] = useState<number | null>(null)
  const baseFrame = payload.frames[Math.min(frameIdx, payload.frames.length - 1)]
  const frame: CodingFrame = useMemo(
    () => (frameOffset === null ? baseFrame : frameVariants(baseFrame)[frameOffset]),
    [baseFrame, frameOffset],
  )

  // The coding-strand bases of that frame — reverse-complemented for a gene on the minus strand,
  // which is the only reading in which "synonymous" means anything.
  const coding = useMemo(() => frameSequence(payload.sequence, frame), [payload.sequence, frame])
  // Region offset 0: positions come back as indices INTO the coding strand and are mapped to the
  // construct below, which for a reverse gene mirrors them and complements the base.
  const region: CodingRegion = useMemo(() => ({ offset: 0, sequence: coding }), [coding])

  // The selection is the SEARCH range (#81 point 4): frame from the whole gene, proposals only where
  // the user is looking.
  // A selection that shares no coding base with the frame (inside an intron of a joined CDS) searches nothing: `undefined` would have meant the whole gene.
  const window = useMemo(
    () => selectionWindowInFrame(frame, payload.selection, payload.seqLen) ?? NO_CODING_BASE_SELECTED,
    [frame, payload.selection, payload.seqLen],
  )
  const searchable = useMemo(
    () => (window ? coding.slice(window.from, window.to + 1) : ''),
    [coding, window],
  )
  // Does the selection leave codons of the coding region out of the search?
  const selectionNarrowsTheSearch = window.from > 0 || window.to < coding.length - 1
  const [gcTarget, setGcTarget] = useState(() => Math.round(gcFraction(coding) * 100))

  const posOf = (indexInFrame: number) => toConstructPosition(frame, payload.seqLen, indexInFrame)

  // Only the enzymes that are actually USABLE HERE are offered (listing all of them is useless
  // when only 3 cut, and the same for introducing). "Usable" means something
  // different per goal, and each is the honest reading of the question being asked:
  //   remove    → the site is present in the searched stretch
  //   introduce → the site can be CREATED there without changing the protein (canIntroduceMotif,
  //               a per-codon feasibility test, so screening 353 enzymes stays interactive)
  const availableHere = useMemo(() => {
    if (goal === 'gc') return undefined
    const names = new Set<string>()
    for (const e of getAllEnzymeDefs(getCustomEnzymes())) {
      if (!e.site) continue
      const usable =
        goal === 'remove'
          ? findMotif(searchable, e.site).length > 0
          : canIntroduceMotif(region, e.site, window)
      if (usable) names.add(e.name.toLowerCase())
    }
    return names
  }, [goal, searchable, region, window])

  // WHAT THE EMBEDDED MAP DRAWS (issue #118: "should show ... all recognition sides that could be
  // removed"): every site that COULD be removed, plus whatever is picked — see `mapEnzymeNames`
  // below for why the pick does not replace the overview (#123). Removable sites only for
  // "remove" — a site being introduced does not exist yet, so there is nothing there to draw, and
  // filling the map with the whole candidate list would suggest otherwise.
  // The NAME the user picked is the name the map prints — never a lower-cased or substituted one
  //; `availableHere` is keyed lower-case for the picker, so the display names are
  // read back off the definitions rather than reconstructed.
  const pickedEnzymeNames = useMemo(
    () => motifs.filter((m) => m.fromEnzyme).map((m) => m.label),
    [motifs],
  )
  // ONE ROW PER INTERCHANGEABLE SET, not per enzyme (2026-08-27: showing every enzyme
  // is far too much for silent mutations; isoschizomers can be merged as in 'what
  // enzyme cuts here'). The same grouping the dialog uses — site AND both snip offsets, so the
  // members really are swappable — through the shared `groupEnzymeNames`, never a second rule.
  // The dropped names are not hidden: each row carries them as "+n" with the members in its
  // tooltip, because a shortened list that says nothing reads as "MboI is not possible here".
  const groupsHere = useMemo(() => {
    if (!availableHere) return []
    return groupEnzymeNames(
      getAllEnzymeDefs(getCustomEnzymes()).filter((e) => availableHere.has(e.name.toLowerCase())),
    )
  }, [availableHere])
  const offeredNames = useMemo(
    () => new Set(groupsHere.map((g) => g.name.toLowerCase())),
    [groupsHere],
  )
  const groupMembers = useMemo(
    () => new Map(groupsHere.map((g) => [g.name, g.members] as const)),
    [groupsHere],
  )
  // Marked on the map: one representative per group, and only for "remove" — a site being
  // introduced does not exist yet, so there is nothing there to draw.
  const removableHere = useMemo(
    () => (goal === 'remove' ? groupsHere.map((g) => g.name) : []),
    [goal, groupsHere],
  )
  // PICKING ONE ENZYME MUST NOT UNMARK THE OTHERS (issue #123). This used to be
  // `picked.length > 0 ? picked : removableHere`, so the first click on a cut site flipped the map
  // from "every site that could be removed" to "the one you just picked" and every alternative
  // vanished in one step — read, correctly, as the click having applied a filter. The overview and
  // the choice are not competing statements: what you picked is already told apart by the proposal
  // marks (amber bases, blue site), so the cut sites stay as the list of what else is possible.
  // Union, picked first, matched case-insensitively but PRINTED in the name that was picked
  // — `removableHere` carries a group representative's own spelling, which for an
  // isoschizomer pair is not the name in the chip.
  const mapEnzymeNames = useMemo(() => {
    const seen = new Set(pickedEnzymeNames.map((n) => n.toLowerCase()))
    return [...pickedEnzymeNames, ...removableHere.filter((n) => !seen.has(n.toLowerCase()))]
  }, [pickedEnzymeNames, removableHere])

  const gcPlan = useMemo(
    () => (goal === 'gc' ? adjustGc(region, gcTarget / 100, window) : null),
    [goal, region, gcTarget, window],
  )

  // For the empty-result message: which of the named sites are not in the searched stretch at all.
  // "No occurrence — or none that can be removed silently" put two different answers in one
  // sentence, although the code can tell them apart; the student could not, and her task (remove
  // BamHI from pDC044, which has none) stayed open (newcomer audit 2026-10-10, a project rule).
  const absentMotifs = useMemo(
    () => (goal === 'remove' ? motifs.filter((m) => findMotif(searchable, m.motif).length === 0) : []),
    [goal, motifs, searchable],
  )

  const rows: Row[] = useMemo(() => {
    if (goal === 'gc') return (gcPlan?.proposals ?? []).map((p) => ({ proposal: p, motifLabel: 'GC' }))
    const out: Row[] = []
    for (const m of motifs) {
      // a removal must not create a site of ANOTHER listed motif (removeMotif, `alsoAvoid`)
      const found =
        goal === 'remove'
          ? removeMotif(region, m.motif, window, motifs.map((x) => x.motif))
          : introduceMotif(region, m.motif, 50, window)
      for (const p of found) {
        // A site is found (or created) in the CODING sequence. In a joined CDS a stretch of it can run from one exon into the next, which is no site of the
        // construct: its bases are not next to each other there, an intron lies between. Such a site is neither removed nor introduced by editing the codons.
        if (!isContiguousInConstruct(frame, payload.seqLen, p.siteStart, p.siteEnd)) continue
        out.push({ proposal: p, motifLabel: m.label || m.motif })
      }
    }
    return out.sort(
      (a, b) => a.proposal.changedBases - b.proposal.changedBases || a.proposal.siteStart - b.proposal.siteStart,
    )
  }, [goal, motifs, region, gcPlan, window, frame, payload.seqLen]) // eslint-disable-line react-hooks/exhaustive-deps -- posOf reads frame and payload.seqLen

  /**
   * WHAT GETS APPLIED — and there is ONE Apply for it, not one per base (2026-08-28:
   * removing a site in silent mutations had no Apply button, only one per
   * nucleotide change, which made no sense). Removing an enzyme from a region is ONE decision
   * even when it takes four base changes at four occurrences; approving them one at a time asked
   * N times for one decision and left the region half-done if you stopped. Exactly the complaint
   * the GC goal already had answered — this is the same answer for the other two goals.
   *
   * But these rows are NOT a plan the way the GC rows are: they are ALTERNATIVES, several ways to
   * destroy the same occurrence. So the selection holds at most ONE row per SITE — ticking a second
   * way to remove a site unticks the first, because applying both would rewrite the same codon
   * twice and the second edit would silently win.
   */
  const rowKey = rowKeyOf

  // THE DEFAULT DIFFERS BY GOAL, because the two goals mean opposite things by "all of them";
  // the rule itself lives in ./proposalSelection so it can be tested without the OVE-bound view.
  const defaultPicked = useMemo(() => defaultSelection(rows, goal), [goal, rows])

  const [picked, setPicked] = useState<Set<string>>(defaultPicked)
  // `rows` is memoized, so this fires when the proposals themselves change (goal, motifs, frame,
  // region) and not on every render. A kept selection would otherwise point at rows that no longer
  // exist — the same class of bug as a kept index after a re-rank.
  useEffect(() => setPicked(defaultPicked), [defaultPicked])

  const toggleRow = (_r: Row, i: number) => setPicked((prev) => toggleSelection(rows, prev, i))

  const selectedRows = useMemo(() => selectedRowsOf(rows, picked) as Row[], [rows, picked])
  const selectedProposals = useMemo(() => selectedRows.map((r) => r.proposal), [selectedRows])
  const selectedSiteCount = useMemo(() => selectedSiteCountOf(selectedRows), [selectedRows])
  const selectedBaseCount = useMemo(
    () => selectedProposals.reduce((n, p) => n + p.changedBases, 0),
    [selectedProposals],
  )

  /**
   * SWITCHING THE GOAL CLEARS THE CHOSEN SITES (2026-08-28: switching from remove a site to
   * add a site kept the enzyme chosen, but the choice should reset).
   *
   * The chips carried over, and they cannot mean the same thing on the other side of the switch:
   * "BamHI" under *remove* names a site that IS in this stretch, under *introduce* one that is
   * not and would be created. Carrying it over states the second while the user chose the first —
   * and the offered list is filtered by the goal (`onlyNames`), so a carried-over chip can even be
   * one this goal would never have offered. Same reason the proposals reset: the question changed.
   *
   * The persisted list is cleared with it, deliberately: what is remembered across sessions should
   * be what is on screen, not a list that reappears one goal later.
   */
  const switchGoal = (next: SilentGoal) => {
    if (next === goal) return
    setGoal(next)
    setMotifs([])
    saveAvoidMotifs([], undefined, SILENT_MOTIFS_KEY)
  }
  // WHAT IS REMEMBERED IS THE LIST OF THE GOAL THE WINDOW OPENS ON, "Remove a site". A list picked under "Introduce a site" is for this session only: it was saved all the same
  // and came back in the next window, which opens on "Remove a site", as chips of sites to remove with every removal proposal ticked (review finding cs1-13 = cs2-12).
  const remember = (list: AvoidMotif[]) => {
    if (goal === 'remove') saveAvoidMotifs(list, undefined, SILENT_MOTIFS_KEY)
  }

  // Verified over WHAT WOULD BE WRITTEN, not over every row. Checking all rows at once was wrong
  // for the two site goals in a way that could only ever be pessimistic: alternatives for one site
  // overlap, so the combined string is a rewrite that no button can produce, and its verdict said
  // nothing about the edit actually on offer. The GC rows ARE one plan, so there it stays all rows.
  const stillSilent = useMemo(
    () =>
      verifyProteinUnchanged(
        coding,
        applyProposals(region, goal === 'gc' ? rows.map((r) => r.proposal) : selectedProposals),
      ),
    [coding, region, rows, goal, selectedProposals],
  )

  /** The stretch of the plus strand a proposal's site occupies, first to last in plus-strand order (`from > to` across the origin): see `sitePlusSpan`. */
  const siteSpanOf = (p: SilentProposal) => sitePlusSpan(frame, payload.seqLen, p.siteStart, p.siteEnd)
  /** A base change as the plus strand reads it: the letters beside a plus-strand position are the plus strand's, which for a reverse gene are the complement of the coding strand's. */
  const changeText = (e: { from: string; to: string }) => `${toConstructBase(frame, e.from)}→${toConstructBase(frame, e.to)}`

  const showOnMap = (p: SilentProposal) => {
    // On a reverse gene the site runs the other way along the plus strand; select it in plus order.
    const s = siteSpanOf(p)
    api.selectRange(payload.editorName, s.from, s.to)
  }

  /**
   * Apply SEVERAL proposals in one edit — one dialog, one undo step (2026-08-27: changing the
   * GC content meant approving EVERY CHANGE SEPARATELY, which made no sense; and
   * 2026-08-28 for the two site goals, which had kept a per-row Apply).
   *
   * NO confirm dialog of our own in front of it. `replaceRange` already asks — and it is the only
   * layer that knows whether the rewritten bases invalidate any primer annotations, so its wording
   * can be honest where ours could not. Asking twice was measured live
   * (dev/harness/silent-mutations.cjs): the first dialog was ours, the second was the real one, and
   * an edit confirmed once did nothing. One action, one dialog — the rule CodonView follows too.
   *
   * Adjusting GC is not a list of independent offers the way "remove this site" is: the target is a
   * number over the whole region, and it is only reached when every proposed codon swap is made.
   * Approving them one at a time asked the user to confirm N times for one decision, and left the
   * region in a half-adjusted state if they stopped.
   */
  const applyAll = (list: SilentProposal[], what: string) => {
    // Rewrite the SMALLEST plus-strand stretch covering this proposal, not the whole selection: on a
    // reverse gene the edited bases are complemented and run backwards, and the selection may not
    // even contain the codon a straddling site forced us to touch (stretchForCodingEdits, readingFrame.ts).
    const stretch = stretchForCodingEdits(payload.sequence, frame, list.flatMap((p) => p.edits))
    if (!stretch) return
    // The stretch is built from the sequence this window was opened on, and carries those bases as `expected`: replaceRange writes only over a construct that still
    // holds them. A second Apply after a first, or an edit made in the construct meanwhile, would otherwise write the old bases over the changed ones
    // (review finding cs1-01 / cs2-04). Apply stays off once a change went in: the proposals no longer describe the construct (the note at the end says so).
    void Promise.resolve(
      api.replaceRange(payload.editorName, stretch.start, stretch.end, stretch.newSeq, { label: 'Silent mutations', what, expected: stretch.expected }),
    ).then((changed) => {
      // Cancel in the dialog, and a refusal, leave the construct as it was: the proposals still hold and Apply stays on
      if (changed !== false) setApplied(true)
    })
  }

  // Clicking a cut site on the embedded map picks that enzyme (2026-08-27). It goes
  // through the SAME resolve-and-merge the picker's own input uses, so a click and a typed name
  // produce the identical chip — including the de-duplication, which is what makes clicking an
  // already-picked site harmless.
  const addEnzymeFromMap = (name: string) => {
    const resolved = resolveAvoidToken(name, getAllEnzymeDefs(getCustomEnzymes()))
    if (!resolved) return
    setMotifs((prev) => {
      const next = mergeAvoidMotifs([...prev, resolved])
      remember(next)
      return next
    })
  }

  // WHAT WOULD CHANGE, painted on the preview (2026-08-27: a preview of what
  // would change and where the cut site is, perhaps with the changed bases coloured;
  // and, separately, the changed bases coloured for adjust GC too). Built from
  // `rows`, so it covers all three goals without a per-goal branch: the GC plan produces the same
  // proposals as the enzyme goals do.
  //
  // Two colours, two different statements: amber for the BASES that would change (the thing that is
  // decided by clicking Apply) and a muted blue for the recognition SITE that is being removed or
  // created (the reason for the change). The site is left out for GC, where there is none.
  const previewMarks: PreviewMark[] = useMemo(() => {
    const out: PreviewMark[] = []
    for (const r of rows) {
      if (goal !== 'gc') {
        // a site across the origin is one range with start > end, not the span between its two end positions
        const s = siteSpanOf(r.proposal)
        out.push({ start: s.from, end: s.to, name: r.motifLabel, color: '#6b8cbe' })
      }
      for (const e of r.proposal.edits) {
        const at = posOf(e.position)
        // One base wide: `start === end` is a single position, which is what an edit is.
        out.push({ start: at, end: at, name: changeText(e), color: '#d97706' })
      }
    }
    return out
  }, [rows, goal, frame, payload.seqLen])

  const needsMotif = goal !== 'gc'
  // What the sequence view below shows, in counts: the range, the proposals, and the sites marked on it.
  const mapSummary = (
    <>
      {formatNumber(payload.selection.start + 1)}-{formatNumber(payload.selection.end + 1)}
      {previewMarks.length > 0 ? ` · ${formatNumber(rows.length)} proposal${rows.length === 1 ? '' : 's'}` : ''}
      {/* Two counts, because the map now carries two things at once (#123): what is picked,
          and what else could be. Saying only the total would hide which is which. */}
      {mapEnzymeNames.length === 0
        ? ' · no sites marked'
        : pickedEnzymeNames.length === 0
          ? ` · ${formatNumber(mapEnzymeNames.length)} enzyme${mapEnzymeNames.length === 1 ? '' : 's'} with a removable site`
          : mapEnzymeNames.length === pickedEnzymeNames.length
            ? ` · ${formatNumber(pickedEnzymeNames.length)} selected enzyme${pickedEnzymeNames.length === 1 ? '' : 's'}`
            : ` · ${formatNumber(pickedEnzymeNames.length)} selected, ${formatNumber(mapEnzymeNames.length - pickedEnzymeNames.length)} further enzyme${mapEnzymeNames.length - pickedEnzymeNames.length === 1 ? '' : 's'} with a removable site`}
    </>
  )

  return (
    <div style={toolRoot}>
      {/* The header carries the goal too, its sentence as the tooltip; the frame is one row, the sites are one row (20.11.2026, approving the header
          proposals: the result came after some 250 px of controls). */}
      <div style={{ ...toolHeader, alignItems: 'center', flexWrap: 'wrap', rowGap: 6 }}>
        <strong>Silent mutations</strong>
        <span style={toolMuted}>
          {payload.docTitle} · selection {formatBp(rangeLength(payload.selection.start, payload.selection.end, payload.seqLen))} · coding region {formatBp(coding.length)}
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginLeft: 16 }}>
          {GOALS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => switchGoal(g.id)}
              title={g.hint}
              style={{ ...pill, ...(goal === g.id ? pillActive : null) }}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <div style={toolBody}>
        {/* THE FRAME, stated before anything else. It comes from the annotation — the selection only
            says where to look — and a wrong frame is the one error that would otherwise pass every
            check this tool makes (#81). */}
        <div style={{ ...frameBox, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <strong>Reading frame:</strong> {describeFrame(frame)}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {payload.frames.length > 1 && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={toolMuted}>Annotation</span>
                <select
                  value={frameIdx}
                  onChange={(e) => {
                    setFrameIdx(Number(e.target.value))
                    setFrameOffset(null)
                  }}
                  style={numberInput}
                >
                  {payload.frames.map((f, i) => (
                    <option key={f.id} value={i}>
                      {f.featureType} {f.featureName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span style={toolMuted}>Frame</span>
            {[0, 1, 2].map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setFrameOffset(o === baseFrame.frameOffset ? null : o)}
                style={{ ...pill, ...(frame.frameOffset === o ? pillActive : null) }}
                title={
                  o === baseFrame.frameOffset
                    ? 'Frame of the annotation'
                    : 'Override the annotated frame'
                }
              >
                +{o}
                {o === baseFrame.frameOffset ? ' (annotated)' : ''}
              </button>
            ))}
          </div>
        </div>
        {needsMotif && (
          <AvoidSitesPicker
            value={motifs}
            onChange={(next) => {
              setMotifs(next)
              remember(next)
            }}
            onlyNames={offeredNames}
            groupMembers={groupMembers}
            emptyNote={
              goal === 'remove'
                ? 'No recognition site of a listed enzyme in the selection.'
                : 'No listed enzyme site can be introduced without changing the protein.'
            }
            label={
              goal === 'remove'
                ? `Sites to remove${availableHere ? ` (${groupsHere.length} present)` : ''}`
                : `Sites to introduce${availableHere ? ` (${groupsHere.length} possible)` : ''}`
            }
            hint={
              goal === 'remove'
                ? 'Enzymes with a site in the selection, or a DNA motif.'
                : 'Enzymes whose site can be created without changing the protein, or a DNA motif.'
            }
            inline
            trailing={<span style={toolMuted}>{mapSummary}</span>}
          />
        )}

        {goal === 'gc' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>Target GC</span>
            <input
              type="number"
              min={0}
              max={100}
              value={gcTarget}
              onChange={(e) => setGcTarget(Number(e.target.value))}
              style={numberInput}
            />
            <span style={toolMuted}>
              % (now {(gcFraction(coding) * 100).toFixed(1)} %
              {gcPlan ? ` → ${(gcPlan.gcAfter * 100).toFixed(1)} %` : ''})
            </span>
          </label>
        )}

        {/* The condition that was checked: the codons that may change are those of the SELECTION, the target is measured on the whole coding region. When the selection narrows the search the
            message says so ("in the selection"): it was blamed on synonymous substitution alone, although the same target is reached when the whole region may change (review finding cs1-12). */}
        {goal === 'gc' && gcPlan?.short && (
          <div style={warn}>
            {gcTarget} % GC is not reachable by synonymous substitution{selectionNarrowsTheSearch ? ' in the selection' : ''}; closest: {(gcPlan.gcAfter * 100).toFixed(1)} %.
          </div>
        )}

        {/* issue #118 — the searched stretch itself, live, with the sites drawn on it. The absolute
            range is in the line above; the view holds the region only. */}
        <div>
          {/* the counts stand at the end of the sites row when there is one, else here above the view */}
          {!needsMotif && <div style={{ ...toolMuted, marginBottom: 4 }}>{mapSummary}</div>}
          <Suspense fallback={<div style={toolMuted}>Loading sequence view…</div>}>
            <SelectionSequenceView
              sourceEditorName={payload.editorName}
              selection={payload.selection}
              enzymeNames={mapEnzymeNames}
              height="fit"
              marks={previewMarks}
              onCutsiteClick={addEnzymeFromMap}
            />
          </Suspense>
        </div>

        {needsMotif && motifs.length === 0 && (
          <div style={toolMuted}>Select an enzyme or enter a motif.</div>
        )}

        {needsMotif && motifs.length > 0 && rows.length === 0 && (
          <div style={warn}>
            {goal === 'remove'
              ? (() => {
                  const label = (ms: typeof motifs) => ms.map((m) => m.label || m.motif).join(', ')
                  const present = motifs.filter((m) => !absentMotifs.includes(m))
                  return [
                    absentMotifs.length
                      ? `${label(absentMotifs)}: no occurrence in the selected coding region.`
                      : '',
                    present.length
                      ? `${label(present)}: cannot be removed by synonymous substitution (site within Met/Trp codons).`
                      : '',
                  ].filter(Boolean).join(' ')
                })()
              : 'The site cannot be created by synonymous substitution (Met and Trp are encoded by a single codon).'}
          </div>
        )}

        {rows.length > 0 && (
          <>
            <div style={toolMuted}>
              {formatNumber(rows.length)} proposal{rows.length === 1 ? '' : 's'}, ordered by number of base changes. {stillSilent ? 'Protein unchanged.' : 'WARNING: the protein would change.'}
            </div>
            <table style={toolTable}>
              <thead>
                <tr>
                  {goal !== 'gc' && <th style={{ ...toolTh, width: 28 }}></th>}
                  <th style={toolTh}>Position</th>
                  <th style={toolTh}>Change</th>
                  <th style={toolTh}>Codon</th>
                  <th style={toolTh}>Amino acid</th>
                  <th style={toolTh}>{goal === 'gc' ? 'Effect' : 'Site'}</th>
                  <th style={toolTh}></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.proposal.siteStart}:${i}`}>
                    {goal !== 'gc' && (
                      <td style={toolTd}>
                        <input
                          type="checkbox"
                          checked={picked.has(rowKey(r, i))}
                          onChange={() => toggleRow(r, i)}
                          aria-label={`Use this change at ${formatNumber(posOf(r.proposal.siteStart) + 1)}`}
                        />
                      </td>
                    )}
                    <td style={toolTd}>
                      {r.proposal.edits.map((e) => formatNumber(posOf(e.position) + 1)).join(', ')}
                    </td>
                    <td style={toolTd}>
                      {r.proposal.edits.map(changeText).join(', ')}
                      <span style={toolMuted}>
                        {' '}
                        ({r.proposal.changedBases} base{r.proposal.changedBases === 1 ? '' : 's'})
                      </span>
                    </td>
                    <td style={toolTd}>
                      {r.proposal.codonChanges.map((c) => `${c.from}→${c.to}`).join(', ')}
                    </td>
                    <td style={toolTd}>
                      {r.proposal.codonChanges.map((c) => c.aa).join(', ')}{' '}
                      <span style={toolMuted}>unchanged</span>
                    </td>
                    <td style={toolTd}>
                      {goal === 'gc' ? (
                        <span style={toolMuted}>GC</span>
                      ) : (
                        <>
                          {r.motifLabel}{' '}
                          <span style={toolMuted}>
                            {formatNumber(siteSpanOf(r.proposal).from + 1)}-{formatNumber(siteSpanOf(r.proposal).to + 1)}
                          </span>
                        </>
                      )}
                    </td>
                    <td style={toolTd}>
                      {/* Each row is a DIFFERENT way to change one site, so what a row offers is a
                          CHOICE (the checkbox), not an action. The action is the single Apply below
                          — a per-row Apply made removing an enzyme that cuts four times into four
                          confirmations for one decision. */}
                      <button type="button" style={linkBtn} onClick={() => showOnMap(r.proposal)}>
                        Show
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {goal !== 'gc' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="bp3-button bp3-intent-primary"
                  onClick={() =>
                    applyAll(
                      selectedProposals,
                      goal === 'remove'
                        ? selectedSiteCount === 1
                          ? 'the site removal'
                          : `${selectedSiteCount} site removals`
                        : 'the new site',
                    )
                  }
                  disabled={!selectedProposals.length || !stillSilent || applied}
                  title={applied ? STALE_AFTER_APPLY : undefined}
                >
                  Apply {formatNumber(selectedBaseCount)} base change
                  {selectedBaseCount === 1 ? '' : 's'} at {formatNumber(selectedSiteCount)} site
                  {selectedSiteCount === 1 ? '' : 's'}
                </button>
                <span style={toolMuted}>
                  {selectedProposals.length === 0
                    ? goal === 'remove'
                      ? 'Select one change per site.'
                      : 'Select a change.'
                    : 'One undo step.'}
                </span>
              </div>
            )}
            {goal === 'gc' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="bp3-button bp3-intent-primary"
                  onClick={() => applyAll(rows.map((r) => r.proposal), 'the GC adjustment')}
                  disabled={!rows.length || !stillSilent || applied}
                  title={applied ? STALE_AFTER_APPLY : undefined}
                >
                  Apply all {formatNumber(rows.length)} change{rows.length === 1 ? '' : 's'}
                </button>
                <span style={toolMuted}>
                  {gcPlan
                    ? `${(gcFraction(coding) * 100).toFixed(1)} % → ${(gcPlan.gcAfter * 100).toFixed(1)} % GC`
                    : ''}
                </span>
              </div>
            )}
          </>
        )}

        {applied && <div style={toolMuted}>{STALE_AFTER_APPLY}</div>}
      </div>
    </div>
  )
}

const pill: CSSProperties = {
  background: CHROME_INPUT_BG,
  border: `1px solid ${CHROME_BORDER}`,
  borderRadius: 4,
  color: CHROME_TEXT,
  cursor: 'pointer',
  font: '13px system-ui',
  padding: '4px 10px',
}
const pillActive: CSSProperties = { background: '#2b4a6f', borderColor: '#3d6a9c' }
const numberInput: CSSProperties = {
  background: CHROME_INPUT_BG,
  border: `1px solid ${CHROME_BORDER}`,
  borderRadius: 4,
  color: CHROME_TEXT,
  font: '13px system-ui',
  padding: '3px 6px',
  width: 70,
}
const linkBtn: CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: '#7fb2e5',
  cursor: 'pointer',
  font: '12px system-ui',
  padding: 0,
  textDecoration: 'underline',
}
const frameBox: CSSProperties = {
  background: 'rgba(127,178,229,0.08)',
  border: '1px solid rgba(127,178,229,0.3)',
  borderRadius: 4,
  font: '12px system-ui',
  padding: '6px 8px',
}
const warn: CSSProperties = {
  background: 'rgba(255,196,0,0.08)',
  border: '1px solid rgba(255,196,0,0.35)',
  borderRadius: 4,
  font: '12px system-ui',
  padding: '6px 8px',
}
