// The shared chrome of a TOOL-RESULT window (digest, comparator, codon, PCR, GC profile, library
// search). Every one of them had its own copy of the same `root` / `header` / `body` / `table` /
// `th` / `td` objects — ComparatorView and DigestView alone shared 249 tokens — so a change to the
// look of "a tool window" meant editing five files and, in practice, editing three of them.
//
// Kept as plain style OBJECTS rather than a wrapper component on purpose: the five views differ in
// what goes INSIDE the body (a gel, a table, a plot, a virtual list), so a component would only
// have wrapped two divs while forcing every view through someone else's layout. The duplication
// worth removing was the chrome, not the structure.
//
// The small per-view differences that DO exist are expressed by spreading and overriding, e.g.
// `{ ...toolBody, gap: 18 }` — visible at the call site instead of hidden in a near-identical copy.
import type { CSSProperties } from 'react'
// One source for the chrome colours (src/ui/chromeColors.ts) — same values, named once.
import { CHROME_BG, CHROME_TEXT } from '../ui/chromeColors'

/** Full-height column: the window's outermost element. */
export const toolRoot: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: CHROME_BG,
  color: CHROME_TEXT,
  font: '13px system-ui, sans-serif',
}

/** Title strip: tool name plus a dimmed subtitle saying what it ran on. */
export const toolHeader: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  gap: 10,
  padding: '8px 12px',
  borderBottom: '1px solid rgba(255,255,255,0.08)',
}

/** The scrolling content area. `gap` is the usual per-view override. */
export const toolBody: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
}

/** A results table. Views that must not wrap add `whiteSpace: 'nowrap'` to th/td. */
export const toolTable: CSSProperties = { borderCollapse: 'collapse', width: '100%', fontSize: 13 }

export const toolTh: CSSProperties = {
  textAlign: 'left',
  padding: '6px 10px',
  borderBottom: '1px solid rgba(255,255,255,0.15)',
  opacity: 0.7,
  fontWeight: 600,
}

export const toolTd: CSSProperties = {
  padding: '5px 10px',
  borderBottom: '1px solid rgba(255,255,255,0.06)',
}

/** Dimmed secondary text (the header's subtitle, footnotes under a table). */
export const toolMuted: CSSProperties = { opacity: 0.6, fontSize: 12 }

/** An amber caveat box: something the result will NOT show, stated rather than hidden (bands that
 *  co-migrate, fragments off the gel, an enzyme that does not cut). NOT for errors — it says what a
 *  correct answer leaves out. Named here because the manual digest and the comparator's fallback
 *  make the same statement and it must not read as two different kinds of warning. */
export const toolNote: CSSProperties = {
  background: 'rgba(232,163,61,0.12)',
  border: '1px solid rgba(232,163,61,0.4)',
  color: '#f0c987',
  borderRadius: 4,
  padding: '7px 9px',
  fontSize: 12,
  lineHeight: 1.4,
}
