// Regenerate src/fixtures/dense.backend.gb — the M2 release gate's BACKEND-PATH
// golden artifact.
//
// Pipeline (the authoritative export path, exactly as the app runs it):
//   dense.gb  --genbankToJson-->  OVE sequenceData (the same shape the redux
//                                 slice holds and the Export button POSTs)
//             --backend build_genbank-->  GenBank text  (Biopython, backend/main.py)
//
// The committed dense.backend.gb is therefore the BACKEND exporter's own output
// (NOT OVE's jsonToGenbank) — that is the whole point: it proves OVE reopens the
// Biopython output losslessly, colors included.
//
// Run to regenerate after the backend exporter changes:
//   PYTHONUTF8=1 node scripts/gen-dense-backend-gb.mjs
//
// (Windows: `python`, not python3. Needs backend deps importable — they are, per
// Plan 03-01.)

import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genbankToJson } from '@teselagen/bio-parsers'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const densePath = path.join(root, 'src', 'fixtures', 'dense.gb')
const outPath = path.join(root, 'src', 'fixtures', 'dense.backend.gb')

// 1. Parse dense.gb the way the app does — genbankToJson yields the OVE
//    sequenceData (name / sequence / circular / features[] / primers[]).
const gb = readFileSync(densePath, 'utf8')
const seqData = genbankToJson(gb)[0].parsedSequence

// 2. Feed that sequenceData to the backend's authoritative build_genbank via a
//    tiny stdin bridge, so the golden is byte-for-byte the Biopython exporter.
const py = [
  'import sys, json',
  'from backend.main import build_genbank',
  'seqdata = json.load(sys.stdin)',
  'sys.stdout.write(build_genbank(seqdata))',
].join('; ')

const res = spawnSync('python', ['-c', py], {
  cwd: root,
  input: JSON.stringify(seqData),
  encoding: 'utf8',
  env: { ...process.env, PYTHONUTF8: '1' },
})

if (res.status !== 0) {
  console.error(res.stderr)
  throw new Error(`build_genbank failed (exit ${res.status})`)
}

// 3. Inject a provenance COMMENT block (biopython places COMMENT immediately
//    before FEATURES) documenting HOW this file was generated. A record-level
//    COMMENT is NOT a feature, so the gate's feature-by-feature matching is
//    unaffected.
const provenance =
  'COMMENT     GENERATED FILE — do not hand-edit. Produced by\n' +
  '            scripts/gen-dense-backend-gb.mjs: genbankToJson(dense.gb) ->\n' +
  '            backend build_genbank (backend/main.py, the authoritative\n' +
  '            Biopython exporter). Regenerate after backend changes.\n'
let text = res.stdout
text = text.replace(/^FEATURES /m, provenance + 'FEATURES ')

writeFileSync(outPath, text, 'utf8')
console.log(`Wrote ${outPath} (${text.length} bytes) via backend build_genbank.`)
