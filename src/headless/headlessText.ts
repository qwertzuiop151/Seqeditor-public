// The short readable form of an answer (`--text`): the JSON of the result laid out as an indented outline, long lists cut after a few entries with their count, and long strings
// (bases, GenBank text) cut with their length. It is for a person reading the terminal; a program reads the JSON.
import type { HeadlessAnswer } from './headlessContract'

const MAX_ITEMS = 25
const MAX_STRING = 90

function scalar(v: unknown): string {
  if (typeof v === 'string') return v.length > MAX_STRING ? `${JSON.stringify(v.slice(0, MAX_STRING))}... (${v.length} characters)` : v.includes('\n') ? JSON.stringify(v) : v
  return JSON.stringify(v)
}

function isScalar(v: unknown): boolean {
  return v === null || typeof v !== 'object'
}

function lines(v: unknown, indent: string): string[] {
  if (isScalar(v)) return [`${indent}${scalar(v)}`]
  if (Array.isArray(v)) {
    if (v.every(isScalar)) {
      const shown = v.slice(0, MAX_ITEMS).map(scalar).join(' ')
      return [`${indent}${shown}${v.length > MAX_ITEMS ? ` ... (${v.length} in all)` : ''}`]
    }
    const out: string[] = []
    v.slice(0, MAX_ITEMS).forEach((item, i) => {
      const inner = lines(item, indent + '  ')
      out.push(`${indent}[${i + 1}]`, ...inner)
    })
    if (v.length > MAX_ITEMS) out.push(`${indent}... ${v.length - MAX_ITEMS} more (${v.length} in all)`)
    return out
  }
  const out: string[] = []
  for (const [k, item] of Object.entries(v as Record<string, unknown>)) {
    if (isScalar(item) || (Array.isArray(item) && item.every(isScalar) && item.length <= MAX_ITEMS)) {
      const text = isScalar(item) ? scalar(item) : (item as unknown[]).map(scalar).join(' ')
      out.push(`${indent}${k}: ${text}`)
    } else {
      out.push(`${indent}${k}:`, ...lines(item, indent + '  '))
    }
  }
  return out
}

/** The readable form of one answer. */
export function textOfAnswer(answer: HeadlessAnswer): string {
  if (!answer.ok) {
    const details = answer.error.details && typeof answer.error.details === 'object' ? lines(answer.error.details, '  ') : []
    return [`${answer.operation}: ${answer.error.kind}: ${answer.error.message}`, ...details].join('\n')
  }
  return [`${answer.operation} (api ${answer.apiVersion}${answer.stable === false ? ', not stable' : ''})`, ...lines(answer.result, '  ')].join('\n')
}
