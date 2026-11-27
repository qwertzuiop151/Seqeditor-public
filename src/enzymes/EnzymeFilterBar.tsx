// issue #47 round 3 — the filter controls for "Enzymes cutting here…".
//
// The report: there was no way to choose which enzymes are shown; two enzymes were chosen and
// they cut five times somewhere in the whole construct. So the
// dialog must narrow the set on the axes that actually decide whether an enzyme is usable —
// and the search box is a refinement, NOT the way in (a filter on several axes).
//
// The four axes and the default (unique cutters only, nothing persisted) live in
// enzymeFilterAxes.ts; this file is only their presentation. Modelled on the Enzymes panel's
// quick-toggles so both places read the same way.
import type { CSSProperties } from 'react'
import type {
  EnzymeFilterState,
  CutCountFilter,
  InRangeFilter,
  EndKind,
  SiteCategory,
} from './enzymeFilterAxes'

const TOTAL_OPTIONS: { key: CutCountFilter; label: string; title: string }[] = [
  { key: 'unique', label: '1×', title: 'Cuts the construct once' },
  { key: 'max2', label: '≤2', title: 'Cuts the construct up to twice' },
  { key: 'max3', label: '≤3', title: 'Cuts the construct up to three times' },
  { key: 'any', label: 'all', title: 'Any number of cuts in the construct' },
]

const RANGE_OPTIONS: { key: InRangeFilter; label: string; title: string }[] = [
  { key: 'exactly1', label: '1', title: 'Cuts the selection once' },
  { key: 'atLeast2', label: '≥2', title: 'Cuts the selection at least twice' },
  { key: 'any', label: 'all', title: 'Any number of cuts in the selection' },
]

const END_OPTIONS: { key: EndKind; label: string; title: string }[] = [
  { key: 'blunt', label: 'blunt', title: 'Blunt end' },
  { key: 'five-prime', label: "5′ overhang", title: '5′ protruding end' },
  { key: 'three-prime', label: "3′ overhang", title: '3′ protruding end' },
]

const SITE_OPTIONS: { key: SiteCategory; label: string; title: string }[] = [
  { key: 4, label: '4', title: '4 bp recognition site' },
  { key: 5, label: '5', title: '5 bp recognition site' },
  { key: 6, label: '6', title: '6 bp recognition site' },
  { key: 7, label: '7+', title: 'Recognition site of 7 bp or longer' },
  { key: 'iis', label: 'Type IIS', title: 'Cleaves outside the recognition site' },
]

export default function EnzymeFilterBar({
  value,
  onChange,
}: {
  value: EnzymeFilterState
  onChange: (next: EnzymeFilterState) => void
}) {
  const toggleIn = <T,>(set: Set<T>, key: T): Set<T> => {
    const next = new Set(set)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  }

  return (
    <div style={bar}>
      <Group label="Cuts in construct">
        {TOTAL_OPTIONS.map((o) => (
          <Pill key={o.key} on={value.totalCuts === o.key} title={o.title} onClick={() => onChange({ ...value, totalCuts: o.key })}>
            {o.label}
          </Pill>
        ))}
      </Group>

      <Group label="Cuts in selection">
        {RANGE_OPTIONS.map((o) => (
          <Pill key={o.key} on={value.inRange === o.key} title={o.title} onClick={() => onChange({ ...value, inRange: o.key })}>
            {o.label}
          </Pill>
        ))}
      </Group>

      <Group label="Ends">
        {END_OPTIONS.map((o) => (
          <Pill key={o.key} on={value.ends.has(o.key)} title={o.title} onClick={() => onChange({ ...value, ends: toggleIn(value.ends, o.key) })}>
            {o.label}
          </Pill>
        ))}
      </Group>

      <Group label="Recognition site (bp)">
        {SITE_OPTIONS.map((o) => (
          <Pill
            key={String(o.key)}
            on={value.siteLengths.has(o.key)}
            title={o.title}
            onClick={() => onChange({ ...value, siteLengths: toggleIn(value.siteLengths, o.key) })}
          >
            {o.label}
          </Pill>
        ))}
      </Group>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
        <input
          type="search"
          value={value.search}
          placeholder="Filter by name…"
          onChange={(e) => onChange({ ...value, search: e.target.value })}
          style={searchStyle}
          aria-label="Filter enzymes by name"
        />
      </div>
    </div>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <span style={groupLabel}>{label}</span>
      <div style={{ display: 'flex', gap: 2 }}>{children}</div>
    </div>
  )
}

function Pill({
  on,
  title,
  onClick,
  children,
}: {
  on: boolean
  title: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button type="button" title={title} onClick={onClick} aria-pressed={on} style={on ? pillOn : pillOff}>
      {children}
    </button>
  )
}

const bar: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 14,
  padding: '6px 8px',
  borderRadius: 4,
  background: 'rgba(255,255,255,0.035)',
  border: '1px solid rgba(255,255,255,0.08)',
}
const groupLabel: CSSProperties = { fontSize: 11, color: 'rgba(255,255,255,0.45)', whiteSpace: 'nowrap' }
const pillBase: CSSProperties = {
  font: 'inherit',
  fontSize: 11,
  lineHeight: '18px',
  padding: '0 7px',
  borderRadius: 3,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}
const pillOff: CSSProperties = {
  ...pillBase,
  background: 'rgba(255,255,255,0.06)',
  border: '1px solid rgba(255,255,255,0.10)',
  color: 'rgba(255,255,255,0.62)',
}
const pillOn: CSSProperties = {
  ...pillBase,
  background: 'rgba(127,178,229,0.22)',
  border: '1px solid #7fb2e5',
  color: '#cfe3f7',
}
const searchStyle: CSSProperties = {
  font: 'inherit',
  fontSize: 11,
  width: 110,
  padding: '2px 6px',
  borderRadius: 3,
  background: 'rgba(0,0,0,0.35)',
  border: '1px solid rgba(255,255,255,0.14)',
  color: '#e8ecf2',
}
