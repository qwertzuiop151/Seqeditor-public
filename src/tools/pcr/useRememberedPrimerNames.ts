// The primer names the user remembered (the store of Custom cloning, cloning/primerNames.ts), as a window that SHOWS them reads them: again whenever the store changes, whichever window of the
// page changed it. The Design part of the PCR window loaded them once when it opened, so a name given in Custom cloning afterwards appeared only after a new naming or after reopening
// (side finding of the review of pcr2-10). The text of the store is the subscribed value, a primitive, so the window renders when the store changed and not otherwise; the names are read
// from the store again when that text differs.
import { useMemo, useSyncExternalStore } from 'react'
import { loadPrimerNames, primerNamesSnapshot, subscribePrimerNames, type PrimerNames } from '../cloning/primerNames'

export function useRememberedPrimerNames(): PrimerNames {
  const stored = useSyncExternalStore(subscribePrimerNames, primerNamesSnapshot, primerNamesSnapshot)
  // `stored` is what makes the names stale: the names themselves are read from the store, the text only says when
  return useMemo(() => loadPrimerNames(), [stored])
}
