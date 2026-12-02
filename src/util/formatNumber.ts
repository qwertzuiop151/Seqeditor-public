// One number formatter for everything the user reads (the product is in scientific
// English, whatever the machine's locale is).
//
// Found live 2026-07-25 while checking the issue #47 dialog on a German Windows: a bare
// `n.toLocaleString()` inherits the OS locale, so "4000 bp" rendered as "4.000 bp" and a ruler tick
// at base 1051 as "1.051". In an English UI that is not merely inconsistent, it is ambiguous — a
// reader sees a decimal point. Every user-facing number goes through here instead.
//
// Note this is about the UI language, NOT about the user: the app is English for everyone, so the
// separator is pinned rather than taken from the browser.
const GROUPED = new Intl.NumberFormat('en-US')

/** Integer with thousands separators, e.g. 4000 -> "4,000". Use for base positions, lengths, counts. */
export function formatNumber(n: number): string {
  return Number.isFinite(n) ? GROUPED.format(n) : String(n)
}

/** A base-pair quantity with its unit, e.g. 4000 -> "4,000 bp". */
export function formatBp(n: number): string {
  return `${formatNumber(n)} bp`
}

const FIXED = new Map<number, Intl.NumberFormat>()
/** A number with exactly `digits` decimals and thousands separators, in the pinned English format: 1.1 -> "1.1" (one decimal), 25 -> "25.0", 0.2 -> "0.2". For volumes and amounts, where the last digit is the pipetting resolution. */
export function formatDecimal(n: number, digits: number): string {
  if (!Number.isFinite(n)) return String(n)
  let f = FIXED.get(digits)
  if (!f) {
    f = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    FIXED.set(digits, f)
  }
  return f.format(n)
}
