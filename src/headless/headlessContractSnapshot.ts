// The forms of the operations as they were pinned for one version of the contract, and the comparison of the forms in the code with that pin. A form of an existing operation (its request
// or its result, a field, a type, a name) that differs from the pin is a change of the contract: it has to come with a new HEADLESS_API_VERSION and a new pin, written in the same commit
// (dev/headless/headless-contract-snapshot-write.mjs). A new operation needs its pin and no new version; an operation that is gone is a change like any other.
import type { HeadlessOperation, Shape } from './headlessContract'

export interface ContractSnapshot {
  apiVersion: number
  operations: Record<string, { stable: boolean; request: Shape; response: Shape }>
}

/** The pin of the operations as they are now. */
export function snapshotOf(operations: readonly HeadlessOperation[], apiVersion: number): ContractSnapshot {
  return {
    apiVersion,
    operations: Object.fromEntries(operations.filter((o) => o.stable).map((o) => [o.name, { stable: o.stable, request: o.request, response: o.response }])),
  }
}

/** JSON with the keys of every object in sorted order, so that two forms that say the same compare equal. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

/** How the forms in the code differ from the pin; empty when the contract holds. */
export function differencesFromSnapshot(operations: readonly HeadlessOperation[], apiVersion: number, pinned: ContractSnapshot): string[] {
  const out: string[] = []
  if (apiVersion !== pinned.apiVersion) {
    out.push(`the version of the forms is ${apiVersion} and the pin is of version ${pinned.apiVersion}: a new version needs a new pin (dev/headless/headless-contract-snapshot-write.mjs), in the same commit`)
  }
  const now = snapshotOf(operations, apiVersion)
  for (const [name, form] of Object.entries(pinned.operations)) {
    const cur = now.operations[name]
    if (!cur) {
      out.push(`the stable operation "${name}" of the pin is gone`)
      continue
    }
    if (canonical(cur.request) !== canonical(form.request)) out.push(`the request form of "${name}" differs from the pin`)
    if (canonical(cur.response) !== canonical(form.response)) out.push(`the result form of "${name}" differs from the pin`)
  }
  for (const name of Object.keys(now.operations)) {
    if (!(name in pinned.operations)) out.push(`the operation "${name}" is not in the pin: add it with dev/headless/headless-contract-snapshot-write.mjs (a new operation needs no new version)`)
  }
  if (out.length && apiVersion === pinned.apiVersion && out.some((d) => /differs from the pin|is gone/.test(d))) {
    out.push('a changed form needs a raised HEADLESS_API_VERSION (src/headless/headlessContract.ts) with its new pin')
  }
  return out
}
