// The settings of the Custom cloning window: a button "Settings" in its header and, behind it, the panel of the limits and rules the planners work with (cloningRuleSettings.ts): the target values for the primers,
// the limits of an oligo, of a Gibson overlap, of a Type IIS overhang and of the short parts. A change applies at once, the window plans anew with it. Opened the way the display options behind the gear of the top
// bar are (a panel under its button, closed by a click outside or Escape); the panel grew out of the failure message of a part for which no annealing part passes the G/C rules, which is a rule a person may want
// to lower (30.11.2026).
import { useEffect, useRef, useState } from 'react'
import NumberInput from '../../ui/NumberInput'
import { useConfirm } from '../../workspace/confirmService'
import { useOutsideClose } from '../../workspace/useOutsideClose'
import { toolMuted, toolNote } from '../toolWindowStyles'
import { DEFAULT_RULES } from './cloningTypes'
import { RULE_FIELDS, RULE_GROUPS, effectiveRules, resetRuleOverrides, ruleConflicts, setRuleOverride, useRuleOverrides, type RuleField } from './cloningRuleSettings'

const ROW: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 64px 104px', alignItems: 'center', gap: 8, padding: '2px 0' }

function RuleRow({ field, value }: { field: RuleField; value: number }) {
  const changed = value !== DEFAULT_RULES[field.key]
  return (
    <label style={ROW} title={field.hint}>
      <span style={changed ? { fontWeight: 600 } : undefined}>{field.label}</span>
      <NumberInput className="bp3-input bp3-small" style={{ width: 64, textAlign: 'right' }} aria-label={field.label} value={value} min={field.min} max={field.max} onCommit={(n) => setRuleOverride(field.key, n)} />
      <span style={{ ...toolMuted, whiteSpace: 'nowrap' }}>
        {field.unit ? `${field.unit}, ` : ''}default {DEFAULT_RULES[field.key]}
      </span>
    </label>
  )
}

export default function CloningSettings() {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const confirm = useConfirm()
  const overrides = useRuleOverrides()
  const rules = effectiveRules(overrides)
  const changed = Object.keys(overrides).length
  const conflicts = ruleConflicts(rules)
  useOutsideClose(root, open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div ref={root} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className="bp3-button bp3-small bp3-icon-cog"
        data-tour="custom-settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Limits and rules of the planner: primers, overlaps, overhangs and short parts"
        onClick={() => setOpen((o) => !o)}
      >
        Settings
      </button>
      {open && (
        <div className="app-view-menu bp3-dark" role="dialog" aria-label="Custom cloning settings" style={{ left: 'auto', right: 0, width: 'min(840px, calc(100vw - 64px))', maxHeight: 'min(640px, 80vh)', overflow: 'auto', padding: '10px 14px 4px', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <strong>Limits and rules of the planner</strong>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              className="bp3-button bp3-small"
              disabled={!changed}
              title={changed ? 'Sets every limit and rule to its default' : 'Every limit and rule has its default'}
              onClick={async () => {
                if (await confirm({ title: 'Restore defaults', message: 'Restore the default limits and rules of Custom cloning?', confirmLabel: 'Restore', danger: true })) resetRuleOverrides()
              }}
            >
              Restore defaults
            </button>
          </div>
          <div style={{ columnWidth: 390, columnGap: 28 }}>
            {RULE_GROUPS.map((group) => (
              <section key={group} style={{ breakInside: 'avoid', marginBottom: 12 }}>
                <h4 style={{ margin: '0 0 4px', fontSize: 11, fontWeight: 600, opacity: 0.7 }}>{group}</h4>
                {RULE_FIELDS.filter((f) => f.group === group).map((f) => (
                  <RuleRow key={f.key} field={f} value={rules[f.key]} />
                ))}
              </section>
            ))}
          </div>
          {conflicts.map((c) => (
            <div key={c} style={toolNote}>
              {c}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
