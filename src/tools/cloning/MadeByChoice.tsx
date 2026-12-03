// "Made by" in the parts list: how a part is made. PCR is the default; "Annealed oligos" (a duplex that presents the overhangs of the neighbours, Type IIS) and "Overlap extension" (tiles that assemble
// the part, amplified with the outer primers) are offered only where they apply to the part (shortParts.ts waysToMake), so a part for which no other way applies shows no choice at all. The way
// a part has chosen is always shown, also where it no longer applies (another method, an edited part), with the reason as its title, so that it can be turned back to PCR.
import type { CSSProperties } from 'react'
import { segmentButtonClass } from '../../ui/segmentButton'
import { toolMuted } from '../toolWindowStyles'
import { DEFAULT_RULES, type CloningRules, type MadeBy } from './cloningTypes'
import { MADE_BY_WORDS, waysToMake } from './shortParts'
import type { Chemistry } from './planCloning'

export type MadeByOption = 'pcr' | MadeBy

/**
 * The options the choice shows for a part of `length` bp: PCR, each other way that applies, and the way the part has chosen. Fewer than two options: no choice is shown. A part that a
 * neighbour's primer carries (up to `maxCarried` bp) is made that way by the lab's standard and shows no choice, unless it has chosen another way.
 */
export function madeByOptions(length: number, chemistry: Chemistry, current?: MadeBy, rules: CloningRules = DEFAULT_RULES): { option: MadeByOption; reason?: string }[] {
  if (length <= rules.maxCarried && !current) return []
  const ways = waysToMake(length, chemistry, rules)
  const out: { option: MadeByOption; reason?: string }[] = [{ option: 'pcr' }]
  for (const way of ['annealed', 'overlap'] as const) {
    const applies = ways[way]
    if (applies.ok) out.push({ option: way })
    else if (current === way) out.push({ option: way, reason: applies.reason })
  }
  return out.length < 2 ? [] : out
}

export default function MadeByChoice({ partName, length, chemistry, current, onChoose, rules, style }: { partName: string; length: number; chemistry: Chemistry; current: MadeBy | undefined; onChoose: (madeBy: MadeBy | undefined) => void; rules?: CloningRules; style?: CSSProperties }) {
  const options = madeByOptions(length, chemistry, current, rules)
  if (!options.length) return null
  return (
    // a line of its own under the row of the part, indented to the name (the index column of the row, its gap and the padding of the texts under the name: 22 + 4 + 6 px); it wraps where the list is narrower than the options
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '2px 6px 4px 32px', ...style }}>
      <span style={{ ...toolMuted, fontSize: 11, whiteSpace: 'nowrap' }}>Made by</span>
      <div className="bp3-button-group bp3-small" role="radiogroup" aria-label={`Made by, ${partName}`}>
        {options.map(({ option, reason }) => {
          const selected = (current ?? 'pcr') === option
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              className={segmentButtonClass(selected)}
              style={reason ? { color: '#e4a15c' } : undefined}
              title={reason ?? undefined}
              onClick={() => onChoose(option === 'pcr' ? undefined : option)}
            >
              {MADE_BY_WORDS[option]}
            </button>
          )
        })}
      </div>
    </div>
  )
}
