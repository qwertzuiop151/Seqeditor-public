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
import { Suspense, lazy, useMemo, useState, type CSSProperties } from 'react'
import {
  choiceAfterToggle,
  defaultSelection,
  rowKeyOf,
  selectedRowsOf,
  selectedSiteCountOf,
  selectionInForce,
  type RowChoice,
} from './proposalSelection'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import AvoidSitesPicker from '../codon/AvoidSitesPicker'
import {
  SILENT_MOTIFS_KEY,
  loadAvoidMotifs,
  saveAvoidMotifs,
  mergeAvoidMotifs,
  resolveAvoidToken,
  type AvoidMotif,
} from '../codon/avoidMotifs'
import { TOOL_BODY_PADDING, toolRoot, toolHeader, toolBody, toolStickyBar, toolStickyFooter, toolTable, toolTh, toolTd, toolMuted } from '../toolWindowStyles'
import type { ToolResultApi } from '../toolTypes'
import { formatBp, formatNumber } from '../../util/formatNumber'
import { gcFractionOfLength } from '../../util/dna'
import { rangeLength } from '../../util/rangeGeometry'
import { describeFrame, frameSequence, sitePlusSpan, stretchForCodingEdits, toConstructPosition, type CodingFrame } from '../../util/readingFrame'
import { removalNotes } from './removalNotes'
import {
  absentMotifsOf,
  annotatedFrameOf,
  changeTextOf,
  enzymeGroupsOf,
  enzymesUsableHere,
  frameInForce,
  mapCaptionOf,
  mapEnzymeNamesOf,
  previewMarksOf,
  proteinStaysTheSame,
  searchableOf,
  searchWindowOf,
  selectionNarrowsTheSearch,
  silentRows,
  type SilentRow,
} from './silentWindowDerivations'
import { CHROME_BG, CHROME_BORDER, CHROME_INPUT_BG, CHROME_TEXT } from '../../ui/chromeColors'
// issue #118 — the live excerpt of the sequence, the REAL OVE Sequence View, the
// same component the "Enzymes cutting here" dialog embeds. React.lazy because a static import would
// drag the OVE store graph — and `@teselagen/ove/ove.css` — into this tool's module graph, which the
// node test environment cannot parse.
const SelectionSequenceView = lazy(() => import('../../enzymes/SelectionSequenceView'))

import { adjustGc, type CodingRegion, type SilentGoal, type SilentProposal } from './silentMutation'
import { stepButton } from '../../ui/nextStep'
import type { SilentSiteSeed } from './cutSiteQuickPath'
import { nextFieldClass } from '../../ui/nextStepField'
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
  /** The window was started from the right-click menu of a cut site (cutSiteQuickPath.ts): this enzyme is the site to remove, chosen already, and the selection is that site. */
  siteSeed?: SilentSiteSeed
}

/** What the window says, and what the disabled Apply buttons give as their reason, once a change went into the construct. */
const STALE_AFTER_APPLY = 'Proposals refer to the sequence before the applied changes. Reopen the module to update.'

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
  // A start from the right-click menu of a cut site has that site's enzyme as the one site to remove, in place of the remembered list: the user asked for THIS site. It is not written to what is remembered;
  // only a change the user makes in the window is (`remember`).
  const [motifs, setMotifs] = useState<AvoidMotif[]>(() => {
    const seeded = payload.siteSeed ? resolveAvoidToken(payload.siteSeed.enzyme, getAllEnzymeDefs(getCustomEnzymes())) : null
    return seeded ? [seeded] : loadAvoidMotifs(undefined, SILENT_MOTIFS_KEY)
  })
  const [applied, setApplied] = useState(false)
  // The sequence view is the SECONDARY element of the window (a big view steps back until the step is done): it is collapsed by default and opens only when the user presses its
  // button (29.11.2026). `null` = as the window decides (collapsed); a goal switch hands the decision back to the window.
  const [viewChoice, setViewChoice] = useState<boolean | null>(null)

  // WHICH FRAME. From the annotation, never from the selection (#81). The picker exists because an
  // annotation can be wrong or partial — but the DEFAULT is what the file says, and what is in force
  // is written in the header, so a wrong frame is visible rather than assumed.
  const [frameIdx, setFrameIdx] = useState(0)
  const [frameOffset, setFrameOffset] = useState<number | null>(null)
  const baseFrame = annotatedFrameOf(payload.frames, frameIdx)
  const frame: CodingFrame = useMemo(() => frameInForce(baseFrame, frameOffset), [baseFrame, frameOffset])

  // The coding-strand bases of that frame — reverse-complemented for a gene on the minus strand,
  // which is the only reading in which "synonymous" means anything.
  const coding = useMemo(() => frameSequence(payload.sequence, frame), [payload.sequence, frame])
  // Region offset 0: positions come back as indices INTO the coding strand and are mapped to the
  // construct below, which for a reverse gene mirrors them and complements the base.
  const region: CodingRegion = useMemo(() => ({ offset: 0, sequence: coding }), [coding])

  // The selection is the SEARCH range (#81 point 4): frame from the whole gene, proposals only where
  // the user is looking.
  // A selection that shares no coding base with the frame (inside an intron of a joined CDS) searches nothing: `undefined` would have meant the whole gene.
  const window = useMemo(() => searchWindowOf(frame, payload.selection, payload.seqLen), [frame, payload.selection, payload.seqLen])
  const searchable = useMemo(() => searchableOf(coding, window), [coding, window])
  // Does the selection leave codons of the coding region out of the search?
  const narrowsTheSearch = selectionNarrowsTheSearch(window, coding.length)
  const [gcTarget, setGcTarget] = useState(() => Math.round(gcFractionOfLength(coding) * 100))
  // The target starts at the GC content the region has now, rounded, which can already give a plan of one change: until the user has chosen a target that plan is no choice of his, and Apply is not the next step.
  const [gcTouched, setGcTouched] = useState(false)

  const posOf = (indexInFrame: number) => toConstructPosition(frame, payload.seqLen, indexInFrame)

  // Only the enzymes that are actually USABLE HERE are offered (listing all of them is useless
  // when only 3 cut, and the same for introducing); what "usable" means per goal: enzymesUsableHere.
  const availableHere = useMemo(
    () => enzymesUsableHere(goal, searchable, region, window, getAllEnzymeDefs(getCustomEnzymes())),
    [goal, searchable, region, window],
  )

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
  // enzyme cuts here'): enzymeGroupsOf, the same grouping the dialog uses.
  // The dropped names are not hidden: each row carries them as "+n" with the members in its
  // tooltip, because a shortened list that says nothing reads as "MboI is not possible here".
  const groupsHere = useMemo(() => (availableHere ? enzymeGroupsOf(availableHere, getAllEnzymeDefs(getCustomEnzymes())) : []), [availableHere])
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
  // marks (amber bases, blue site), so the cut sites stay as the list of what else is possible:
  // mapEnzymeNamesOf, the union, picked first, printed in the name that was picked.
  const mapEnzymeNames = useMemo(() => mapEnzymeNamesOf(pickedEnzymeNames, removableHere), [pickedEnzymeNames, removableHere])

  const gcPlan = useMemo(
    () => (goal === 'gc' ? adjustGc(region, gcTarget / 100, window) : null),
    [goal, region, gcTarget, window],
  )

  // For the empty-result message: which of the named sites are not in the searched stretch at all.
  // "No occurrence — or none that can be removed silently" put two different answers in one
  // sentence, although the code can tell them apart; the student could not, and her task (remove
  // BamHI from pDC044, which has none) stayed open (newcomer audit 2026-10-10, a project rule).
  const absentMotifs = useMemo(() => absentMotifsOf(goal, motifs, searchable), [goal, motifs, searchable])

  // The rows, and the sites of a removal that have none (silentRows says how: a removal must not create a site of ANOTHER listed motif, a site that runs from one exon into the next is no site).
  const { rows, blockedSites } = useMemo(
    () => silentRows({ goal, motifs, region, gcPlan, window, frame, seqLen: payload.seqLen }),
    [goal, motifs, region, gcPlan, window, frame, payload.seqLen],
  )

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
  // what is said of the sites to remove that have no row (or not every one): no occurrence, only a rewrite that creates another listed site, no synonymous rewrite
  const removalNoteLines = useMemo(
    () => (goal === 'remove' ? removalNotes({ motifs, absent: absentMotifs, blocked: blockedSites, anyRow: rows.length > 0 }) : []),
    [goal, motifs, absentMotifs, blockedSites, rows.length],
  )

  // The ticks are kept with the rows they were made on and the selection in force is derived from the two (`selectionInForce`): `rows` is memoized, so it is another list exactly when
  // the proposals themselves change (goal, motifs, frame, region), and that list starts from its default in the very render in which it appears, not one render later. A kept
  // selection would otherwise point at rows that no longer exist — the same class of bug as a kept index after a re-rank.
  const [choice, setChoice] = useState<RowChoice | null>(null)
  const picked = selectionInForce(rows, defaultPicked, choice)

  const toggleRow = (_r: SilentRow, i: number) => setChoice((prev) => choiceAfterToggle(rows, selectionInForce(rows, defaultPicked, prev), i))

  const selectedRows = useMemo(() => selectedRowsOf(rows, picked) as SilentRow[], [rows, picked])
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
    setViewChoice(null)
    saveAvoidMotifs([], undefined, SILENT_MOTIFS_KEY)
  }
  // WHAT IS REMEMBERED IS THE LIST OF THE GOAL THE WINDOW OPENS ON, "Remove a site". A list picked under "Introduce a site" is for this session only: it was saved all the same
  // and came back in the next window, which opens on "Remove a site", as chips of sites to remove with every removal proposal ticked (review finding cs1-13 = cs2-12).
  const remember = (list: AvoidMotif[]) => {
    if (goal === 'remove') saveAvoidMotifs(list, undefined, SILENT_MOTIFS_KEY)
  }

  // Verified over WHAT WOULD BE WRITTEN, not over every row (proteinStaysTheSame says why: the GC rows are one plan, the alternatives of a site are not).
  const stillSilent = useMemo(
    () => proteinStaysTheSame(coding, region, goal, rows, selectedProposals),
    [coding, region, rows, goal, selectedProposals],
  )

  /** The stretch of the plus strand a proposal's site occupies, first to last in plus-strand order (`from > to` across the origin): see `sitePlusSpan`. */
  const siteSpanOf = (p: SilentProposal) => sitePlusSpan(frame, payload.seqLen, p.siteStart, p.siteEnd)
  /** A base change as the plus strand reads it (`changeTextOf`). */
  const changeText = (e: { from: string; to: string }) => changeTextOf(frame, e)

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
  // proposals as the enzyme goals do (previewMarksOf: amber for the bases, a muted blue for the site).
  const previewMarks = useMemo(() => previewMarksOf(rows, goal, frame, payload.seqLen), [rows, goal, frame, payload.seqLen])

  const needsMotif = goal !== 'gc'
  // WHAT THE NEXT STEP IS, one element at a time. While no proposal exists to apply it is a FIELD: the sites to remove or introduce, or the target GC (until one is chosen); the field carries the
  // emphasis of the next step (ui/nextStepField.tsx). Once proposals exist it is the change to apply: the blue Apply, or, where nothing is ticked, the choice of a change (the sentence above the table).
  const pickerIsNext = needsMotif && rows.length === 0 && !applied
  const targetIsNext = goal === 'gc' && !applied && (!gcTouched || rows.length === 0)
  const changeIsNext = goal !== 'gc' && rows.length > 0 && selectedProposals.length === 0 && !applied
  // the sequence view is collapsed by default and opens only when the user asks for it with its own button (29.11.2026)
  const viewOpen = viewChoice ?? false
  // What the sequence view below shows, in counts: the range, the proposals, and the sites marked on it.
  const mapSummary = mapCaptionOf({
    selection: payload.selection,
    marks: previewMarks.length,
    proposals: rows.length,
    picked: pickedEnzymeNames.length,
    marked: mapEnzymeNames.length,
  })

  return (
    <div style={toolRoot}>
      {/* The header carries the goal too, its sentence as the tooltip; the frame is one row, the sites are one row (20.11.2026, approving the header
          proposals: the result came after some 250 px of controls). */}
      <div style={{ ...toolHeader, alignItems: 'center', flexWrap: 'wrap', rowGap: 6 }}>
        <strong>Silent mutations</strong>
        <span style={toolMuted}>
          {payload.docTitle} · selection {formatBp(rangeLength(payload.selection.start, payload.selection.end, payload.seqLen))} · coding region {formatBp(coding.length)}
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginLeft: 16 }} data-tour="silent-goal">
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
            check this tool makes (#81). The settings of the window (the frame, the sites or the target GC) stay at the top while a long list of proposals scrolls under them (30.11.2026,
            a project rule); the frame box is translucent, so the opaque surface stands behind it. */}
        <div style={{ ...toolStickyBar(CHROME_BG, TOOL_BODY_PADDING), display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ ...frameBox, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-tour="silent-frame">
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
            dataTour="silent-sites"
            isNext={pickerIsNext}
          />
        )}
        {/* The instruction stands next to its field, at normal contrast (UI prototype P10, a project rule): it was a muted line at the bottom of the window, below the Sequence View, far from the field it is about. */}
        {needsMotif && motifs.length === 0 && <div style={{ fontSize: 13 }}>Select an enzyme or enter a motif.</div>}

        {goal === 'gc' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>Target GC</span>
            <span className={nextFieldClass(targetIsNext)}>
              <input
                type="number"
                min={0}
                max={100}
                value={gcTarget}
                onChange={(e) => {
                  setGcTarget(Number(e.target.value))
                  setGcTouched(true)
                }}
                style={numberInput}
              />
            </span>
            <span style={toolMuted}>
              % (now {(gcFractionOfLength(coding) * 100).toFixed(1)} %
              {gcPlan ? ` → ${(gcPlan.gcAfter * 100).toFixed(1)} %` : ''})
            </span>
          </label>
        )}
        </div>

        {/* The condition that was checked: the codons that may change are those of the SELECTION, the target is measured on the whole coding region. When the selection narrows the search the
            message says so ("in the selection"): it was blamed on synonymous substitution alone, although the same target is reached when the whole region may change (review finding cs1-12). */}
        {goal === 'gc' && gcPlan?.short && (
          <div style={warn}>
            {gcTarget} % GC is not reachable by synonymous substitution{narrowsTheSearch ? ' in the selection' : ''}; closest: {(gcPlan.gcAfter * 100).toFixed(1)} %.
          </div>
        )}

        {needsMotif && motifs.length > 0 && rows.length === 0 && goal !== 'remove' && (
          <div style={warn}>The site cannot be created by synonymous substitution (Met and Trp are encoded by a single codon).</div>
        )}

        {removalNoteLines.length > 0 && <div style={warn}>{removalNoteLines.join(' ')}</div>}

        {rows.length > 0 && (
          <>
            {/* the change to choose is the next step where nothing is ticked: its sentence stands above the table, at the size of the window's own text (it stood beside the disabled Apply, muted, below the table) */}
            {changeIsNext && <div style={{ fontSize: 13 }}>{goal === 'remove' ? 'Select one change per site.' : 'Select a change.'}</div>}
            <div style={toolMuted}>
              {formatNumber(rows.length)} proposal{rows.length === 1 ? '' : 's'}, ordered by number of base changes. {stillSilent ? 'Protein unchanged.' : 'WARNING: the protein would change.'}
            </div>
            <table style={toolTable} data-tour="silent-proposals">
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
            {/* the apply row stays at the bottom edge while a long list of proposals scrolls (30.11.2026, a project rule) */}
            {goal !== 'gc' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, ...toolStickyFooter(CHROME_BG, TOOL_BODY_PADDING) }}>
                {/* blue only while it can act: a change is ticked, the protein is unchanged, nothing was applied yet (UI prototype R61); before that the next step is the tick, which the line beside it says */}
                <button
                  type="button"
                  className={stepButton(selectedProposals.length > 0 && stillSilent && !applied, false)}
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
                {selectedProposals.length > 0 && <span style={toolMuted}>One undo step.</span>}
              </div>
            )}
            {goal === 'gc' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, ...toolStickyFooter(CHROME_BG, TOOL_BODY_PADDING) }}>
                <button
                  type="button"
                  className={stepButton(rows.length > 0 && stillSilent && !applied && gcTouched, false)}
                  onClick={() => applyAll(rows.map((r) => r.proposal), 'the GC adjustment')}
                  disabled={!rows.length || !stillSilent || applied}
                  title={applied ? STALE_AFTER_APPLY : undefined}
                >
                  Apply all {formatNumber(rows.length)} change{rows.length === 1 ? '' : 's'}
                </button>
                <span style={toolMuted}>
                  {gcPlan
                    ? `${(gcFractionOfLength(coding) * 100).toFixed(1)} % → ${(gcPlan.gcAfter * 100).toFixed(1)} % GC`
                    : ''}
                </span>
              </div>
            )}
          </>
        )}

        {applied && <div style={toolMuted}>{STALE_AFTER_APPLY}</div>}

        {/* issue #118 — the searched stretch itself, live, with the sites drawn on it. The absolute range is in the line beside the toggle; the view holds the region only. It stands LAST and opens
            by itself only once there is something to show: before, its 75 enzymes were the first thing in the window, 60 % of its height, under a field nobody was led to. */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: viewOpen ? 6 : 0 }}>
            <button
              type="button"
              className="bp3-button bp3-small"
              aria-expanded={viewOpen}
              title={viewOpen ? 'Hide the sequence view' : 'Show the selected stretch with the sites marked'}
              onClick={() => setViewChoice(!viewOpen)}
            >
              <span className={`bp3-icon bp3-icon-chevron-${viewOpen ? 'down' : 'right'}`} />
              <span>Sequence view</span>
            </button>
            <span style={toolMuted}>{mapSummary}</span>
          </div>
          {viewOpen && (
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
          )}
        </div>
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
