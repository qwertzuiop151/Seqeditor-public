// Loads the real corpus for the alignment preview page, through the SAME code the app uses: the
// .ab1 files go through `parseReadFile` (bio-parsers + Mott trim) and the alignment is computed by
// the real worker (`runAlignment`), not read from a file.
//
// It then holds that live result against the stored Python oracle sitting beside the fixtures. That
// makes the preview page an END-TO-END check of the ported science in the browser: parse → trim →
// align → merge → prune, compared character for character with what SeqAligner's backend answered
// on the same input. The vitest golden-master test proves the modules; this proves the app.
//
// Fixtures live in dev/align-spike/fixtures/ and are served at /spike-align/ by a DEV-ONLY vite
// plugin (dev/vite-plugin-spike-fixtures.js) — in public/ they would be copied into every exe.

import { parseReadFile, type LoadedRead } from '../../align/loadReads'
import { runAlignment } from '../../align/runAlignment'
import type { AlignResult } from '../../align/alignReads'
import { anyToJson } from '@teselagen/bio-parsers'
import type { Feature } from '../../align/view/types'

const BASE = 'spike-align/'
const ORACLE = 'pDC070_KFI556-563_align-oracle_2026-08-16.json'
const REFERENCE = 'pDC070.gbk'
const READ_FILES = [
  'KFI556_68985562_68985562.ab1',
  'KFI557_68985579_68985579.ab1',
  'KFI558_68985586_68985586.ab1',
  'KFI559_68985593_68985593.ab1',
  'KFI560_68985609_68985609.ab1',
  'KFI561_68985616_68985616.ab1',
  'KFI562_68985623_68985623.ab1',
  'KFI563_68985630_68985630.ab1',
]

interface Oracle {
  input: { referenceName: string; reference: string; queries: { file: string; sequence: string }[] }
  response: {
    referenceAligned: string
    results: { alignedSeq: string; score: number; identity: number; gaps: number; mismatches: number; isReversed: boolean }[]
  }
}

export interface OracleAgreement {
  /** Every checked quantity matched the Python backend. */
  ok: boolean
  /** Human-readable, shown on the page — empty when everything agreed. */
  differences: string[]
  checked: number
}

export interface SpikeData {
  referenceName: string
  reference: string
  referenceFeatures: Feature[]
  reads: LoadedRead[]
  result: AlignResult
  agreement: OracleAgreement
}

async function fetchFile(name: string): Promise<File> {
  const res = await fetch(BASE + name)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}: are the fixtures in dev/align-spike/fixtures/?`)
  return new File([await res.arrayBuffer()], name)
}

function featuresOf(parsed: any): Feature[] {
  const raw: any[] = parsed?.features ?? []
  return raw.map((f) => ({
    type: String(f.type ?? 'misc_feature'),
    label: String(f.name ?? f.label ?? f.type ?? ''),
    start: (f.start ?? 0) + 1,
    end: (f.end ?? 0) + 1,
    strand: f.strand === -1 || f.forward === false ? -1 : 1,
  }))
}

function compareToOracle(oracle: Oracle, reads: LoadedRead[], result: AlignResult): OracleAgreement {
  const differences: string[] = []
  let checked = 0

  const add = (what: string, got: unknown, want: unknown) => {
    checked++
    if (got !== want) differences.push(`${what}: ${String(got).slice(0, 40)} != ${String(want).slice(0, 40)}`)
  }

  // REVISED WITH THE ANCHOR-CHAIN CORE (2026-11-03, a project rule), as in
  // alignReads.goldenMaster.test.ts: the oracle smeared the four clones with an inverted fragment
  // into ~50-77 invented mismatches, so for a read with an inverted stretch the check is that the
  // stretch was found and the smear is gone; every other read must still equal the oracle. The
  // merged strings cannot (the smear's insertion columns were on the shared axis), so the reference
  // row is checked to spell the construct instead.
  add('reference row spells the construct', result.referenceAligned.replace(/-/g, ''), oracle.response.referenceAligned.replace(/-/g, ''))

  for (let i = 0; i < result.reads.length; i++) {
    const got = result.reads[i]
    const want = oracle.response.results[i]
    const q = oracle.input.queries[i]
    if (!want || !q) {
      differences.push(`read ${i}: no oracle entry`)
      continue
    }
    // The trimmed read itself is part of the comparison: a different Mott trim would change every
    // number downstream, and blaming the aligner for it would be the wrong diagnosis.
    add(`${q.file} trimmed read`, reads[i].sequence, q.sequence)
    add(`${q.file} isReversed`, got.isReversed, want.isReversed)
    if (got.segments?.some((s) => s.kind === 'inverted')) {
      // drawn as in the clone (2026-11-03 evening): it differs from the construct inside the band, but
      // without the smear's invented gaps
      add(`${q.file} inverted stretch replaces the smear`, want.gaps > 150 && got.gaps < want.gaps / 6, true)
      continue
    }
    add(`${q.file} score`, got.score, want.score)
    add(`${q.file} identity`, got.identity, want.identity)
    add(`${q.file} gaps`, got.gaps, want.gaps)
    add(`${q.file} mismatches`, got.mismatches, want.mismatches)
  }

  return { ok: differences.length === 0, differences, checked }
}

export async function loadSpikeData(onProgress?: (msg: string) => void): Promise<SpikeData> {
  onProgress?.('loading reference…')
  const refFile = await fetchFile(REFERENCE)
  const refOut = await anyToJson(refFile, { acceptParts: true })
  const refRec = Array.isArray(refOut) ? refOut[0] : refOut
  const reference: string = (refRec?.parsedSequence?.sequence ?? '').toUpperCase()
  // The FILE name, not `parsedSequence.name` — that is the GenBank LOCUS line, and on this very
  // file it reads "sequence-71304-e". Measured over the 188-file corpus, 153 have a LOCUS that is
  // not the file name (67 of them literally say "plasmid"), which is why Save-As stopped offering
  // it too (io/saveGenbank.ts).
  const referenceName = REFERENCE.replace(/\.[^.]+$/, '')
  const referenceFeatures = featuresOf(refRec?.parsedSequence)

  const reads: LoadedRead[] = []
  for (let i = 0; i < READ_FILES.length; i++) {
    onProgress?.(`parsing ${READ_FILES[i]} (${i + 1}/${READ_FILES.length})…`)
    reads.push(...(await parseReadFile(await fetchFile(READ_FILES[i]))))
  }

  const result = await runAlignment(
    reference,
    reads.map((r) => ({ id: r.id, name: r.name, sequence: r.sequence })),
    { onProgress: (done, total) => onProgress?.(`aligning ${done}/${total}…`) },
  )

  onProgress?.('comparing with the Python oracle…')
  const oracle: Oracle = await (await fetch(BASE + ORACLE)).json()
  const agreement = compareToOracle(oracle, reads, result)

  return { referenceName, reference, referenceFeatures, reads, result, agreement }
}
