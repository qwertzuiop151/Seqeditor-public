// The operations of the harness, in the order `info` lists them. A new operation is added here and nowhere else (the command line, the library face, `info`, `selftest` and the contract gate all
// read this list).
import type { HeadlessOperation } from './headlessContract'
import { makeInfoOperation } from './headlessInfoOperation'
import { makeSelfTestOperation } from './headlessSelfTest'
import { readOperation, writeGenbankOperation } from './headlessConstructOperations'
import { compareDigestsOperation, digestOperation, enzymesOperation } from './headlessEnzymeAndDigestOperations'
import { gelOperation } from './headlessGelOperation'
import { gcProfileOperation, pcrOperation, tmOperation } from './headlessPrimerOperations'
import { localStructureOperation, rnaFoldingOperation } from './headlessRnaFoldOperation'
import { planCloningOperation, planFamilyOperation } from './headlessCloningOperations'
import { goldenGateOperation, searchLibraryOperation } from './headlessLibraryAndAssemblyOperations'
import { alignReadsOperation } from './headlessReadsOperation'
import { codonOperation, randomSequenceOperation, silentMutationsOperation } from './headlessSequenceDesignOperations'
import { callOperation, exportsOperation } from './headlessGenericCallOperations'

export const OPERATIONS: HeadlessOperation[] = [
  makeInfoOperation(() => OPERATIONS),
  makeSelfTestOperation(() => OPERATIONS),
  readOperation,
  writeGenbankOperation,
  enzymesOperation,
  digestOperation,
  compareDigestsOperation,
  gelOperation,
  pcrOperation,
  tmOperation,
  gcProfileOperation,
  localStructureOperation,
  rnaFoldingOperation,
  planCloningOperation,
  planFamilyOperation,
  alignReadsOperation,
  codonOperation,
  silentMutationsOperation,
  randomSequenceOperation,
  searchLibraryOperation,
  goldenGateOperation,
  exportsOperation,
  callOperation,
]
