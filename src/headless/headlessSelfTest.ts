// `selftest`: the harness checks itself against the fixtures of the repository. Every operation runs its own example (so its request and result forms are those it states), and the answers of
// the operations are compared with numbers that Biopython derived from the original fixture files (src/fixtures/headless/expected-by-biopython.json, made by
// dev/headless/headless-expected-from-biopython.py). A server runs it after every update of its copy of the repository: exit code 0 means that the contract holds there, with that Node and those packages.
//
// It reads only files of the repository (the fixtures); nothing else is needed, and nothing is written.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { NoResultError, type HeadlessOperation } from './headlessContract'
import { withBaseDirectory } from './headlessEnvironment'
import { appVersion } from './headlessInfoOperation'
import { HEADLESS_API_VERSION } from './headlessContract'

const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const FIXTURES = 'src/fixtures/headless/'

interface Check {
  name: string
  /** Throws to fail, returns a sentence to pass with a note, returns 'skipped: why' to skip. */
  run: () => Promise<string | void>
}

type Expected = {
  digest: Record<string, { length: number; ring: Record<string, { cutsBehindBase: Record<string, number[]>; fragments: number[] }>; line?: Record<string, { cutsBehindBase: Record<string, number[]>; fragments: number[] }> }>
  pcr: { forwardStart: number; reverseSiteStart: number; productLength: number }
  gc: { overall: number; window25Lowest: number; window25Highest: number }
  reads: { forward: { mismatchPosition: number; reference: string; read: string }; reverse: { deletionPosition: number; deletedBase: string } }
  tm: Record<string, { sequence: string; tm: number }>
  proteins: Record<string, string>
  search: Record<string, string[]>
  gg: { ringLength: number }
  plan: { targetLength: number }
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
function must(ok: boolean, what: string): void {
  if (!ok) throw new Error(what)
}

export function makeSelfTestOperation(list: () => readonly HeadlessOperation[]): HeadlessOperation {
  return {
    name: 'selftest',
    summary: 'Runs every operation on the fixtures of the repository and compares the answers with the numbers Biopython derived from the same files; exit code 0 means the contract holds.',
    stable: true,
    request: {},
    response: {
      apiVersion: 'integer',
      appVersion: 'string',
      nodeVersion: 'string',
      passed: 'integer',
      failed: 'integer',
      skipped: 'integer',
      checks: [{ name: 'string', status: 'enum:pass,fail,skipped', 'detail?': 'string' }],
    },
    example: {},
    notes: [
      'Needs only the repository and its installed packages: the fixtures are those of src/fixtures/headless/ (and, for the checks of the .dna and .sbd readers, files of src/fixtures; a check is skipped where its file is absent). It reads nothing else and writes nothing.',
      'A check that cannot run because an optional part is missing (the typescript package for "gel", a fixture file) is reported as "skipped" with the reason; it does not fail the run. Any "fail" makes the answer an error of kind "selftest-failed" (exit code 1) with the checks in its details.',
      'Run it after every update of the copy of the repository and after every change of the Node version or of the installed packages.',
    ],
    async run() {
      const { runOperation } = await import('./headlessApi')
      const ops = list()
      const expectedPath = fileURLToPath(new URL('../fixtures/headless/expected-by-biopython.json', import.meta.url))
      if (!existsSync(expectedPath)) throw new NoResultError('selftest-failed', `the fixture ${FIXTURES}expected-by-biopython.json is missing from this copy of the repository`)
      const exp = JSON.parse(readFileSync(expectedPath, 'utf8')) as Expected
      const ask = async (op: string, req: unknown): Promise<Record<string, any>> => {
        const a = await runOperation(op, req)
        if (!a.ok) throw new Error(`${op}: ${a.error.kind}: ${a.error.message}`)
        return a.result as Record<string, any>
      }
      const a = `${FIXTURES}synthetic-plasmid-a.gb`
      const checks: Check[] = []
      const add = (name: string, run: Check['run']) => checks.push({ name, run })

      // 1. every operation answers its own example in the form it states (runOperation compares the result with the stated form)
      for (const op of ops) {
        if (op.name === 'selftest') continue
        add(`${op.name}: its example runs and has the stated form`, async () => {
          const answer = await runOperation(op.name, op.example)
          if (!answer.ok && answer.error.kind === 'missing-dependency') return `skipped: ${answer.error.message}`
          must(answer.ok, answer.ok ? '' : `${answer.error.kind}: ${answer.error.message}`)
        })
      }

      // 2. packages and the runtime
      add('dependency patches are applied (patch-package)', async () => {
        const { jsonToGenbank } = await import('@teselagen/bio-parsers')
        const text = String(jsonToGenbank({ name: 'x', sequence: 'ACGTACGT', circular: true, accession: 'AB1', features: [] } as never, {}))
        must(text.includes('ACCESSION   AB1'), 'the GenBank writer of @teselagen/bio-parsers is not patched: run "npx patch-package" after the install')
      })

      add('the forms of the operations are those pinned for this version of the contract', async () => {
        const { differencesFromSnapshot } = await import('./headlessContractSnapshot')
        const pin = fileURLToPath(new URL('../fixtures/headless/headless-contract-snapshot.json', import.meta.url))
        if (!existsSync(pin)) throw new Error(`the pin ${FIXTURES}headless-contract-snapshot.json is missing from this copy of the repository`)
        const differences = differencesFromSnapshot(ops, HEADLESS_API_VERSION, JSON.parse(readFileSync(pin, 'utf8')))
        must(differences.length === 0, differences.join('; '))
      })

      // 3. the reader and the writer
      add('read: the GenBank fixture is read as the file says', async () => {
        const r = await ask('read', { file: a })
        must(r.construct.length === 3200 && r.construct.circular === true, 'length or topology')
        must(r.construct.features.length === 5 && r.construct.primers.length === 2, 'the number of annotations')
        const cds = r.construct.features.find((f: any) => f.name === 'marker CDS')
        must(cds && cds.start === 3001 && cds.end === 250 && cds.strand === -1, 'the annotation across the origin')
      })
      add('read: the FASTA fixture gives the same bases as the GenBank fixture', async () => {
        const g = await ask('read', { file: a, withSequence: true })
        const f = await ask('read', { file: `${FIXTURES}synthetic-plasmid-a.fasta`, withSequence: true })
        must(String(g.construct.sequence).toUpperCase() === String(f.construct.sequence).toUpperCase(), 'the sequences differ')
      })
      add('read: a SnapGene .dna file of the repository gives its length and annotations', async () => {
        const file = 'src/fixtures/dna/T7-promoter.dna'
        const pinned = `${REPOSITORY_ROOT}src/fixtures/dna/expected-by-the-packets-and-biopython.json`
        if (!existsSync(`${REPOSITORY_ROOT}${file}`) || !existsSync(pinned)) return 'skipped: the .dna fixture is not in this copy'
        const want = JSON.parse(readFileSync(pinned, 'utf8'))['T7-promoter.dna']
        const r = await ask('read', { file })
        must(r.construct.length === want.length, `length ${r.construct.length}, expected ${want.length}`)
        must(r.construct.features.length + r.construct.primers.length >= 1, 'no annotation read')
      })
      add('read: a .sbd file and the GenBank export of the same plasmid hold the same bases', async () => {
        const sbd = 'src/fixtures/pDC128.sbd'
        const gbk = 'src/fixtures/pDC128.seqbuilder.gbk'
        if (!existsSync(`${REPOSITORY_ROOT}${sbd}`) || !existsSync(`${REPOSITORY_ROOT}${gbk}`)) return 'skipped: the .sbd fixtures are not in this copy'
        const x = await ask('read', { file: sbd, withSequence: true })
        const y = await ask('read', { file: gbk, withSequence: true })
        must(String(x.construct.sequence).toUpperCase() === String(y.construct.sequence).toUpperCase(), 'the .sbd and the GenBank export differ in their bases')
      })
      add('write-genbank: a GenBank file is written back byte for byte', async () => {
        const w = await ask('write-genbank', { construct: { file: a } })
        const original = readFileSync(`${REPOSITORY_ROOT}${a}`, 'utf8')
        must(w.keptSourceText === true && w.text === original, 'the text written is not the text of the file')
      })
      add('write-genbank: a construct from bases and annotations is written and read again unchanged', async () => {
        const built = { sequence: 'ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAGGGATCC', name: 'roundtrip', circular: false, features: [{ name: 'orf', type: 'CDS', start: 1, end: 30, strand: 1 }, { name: 'rev', type: 'misc_feature', start: 31, end: 45, strand: -1 }] }
        const w = await ask('write-genbank', { construct: built })
        const back = await ask('read', { text: w.text, fileName: 'roundtrip.gb', circular: false, withSequence: true })
        must(back.construct.sequence.toUpperCase() === built.sequence, 'bases')
        must(back.construct.features.length === 2 && same(back.construct.features.map((f: any) => [f.start, f.end, f.strand]), [[1, 30, 1], [31, 45, -1]]), 'annotations')
      })

      // 4. digests against Biopython
      add('digest: fragment sizes and cut positions of plasmids A, B, C equal those of Bio.Restriction', async () => {
        for (const [file, set] of Object.entries(exp.digest)) {
          for (const [combo, want] of Object.entries(set.ring)) {
            const enzymes = combo.split('+')
            const r = await ask('digest', { constructs: [{ file: `${FIXTURES}${file}` }], enzymes })
            const got = r.results[0]
            must(same(got.fragments, want.fragments), `${file} ${combo}: fragments ${got.fragments} expected ${want.fragments}`)
            for (const [enz, positions] of Object.entries(want.cutsBehindBase)) {
              const cut = got.cuts.find((c: any) => c.enzyme === enz)
              must(!!cut && same(cut.positions, positions), `${file} ${enz}: cut positions ${cut?.positions} expected ${positions}`)
            }
          }
        }
      })
      add('digest: a line is cut into n + 1 fragments, as Bio.Restriction cuts it', async () => {
        const line = exp.digest['synthetic-plasmid-a.gb'].line ?? {}
        for (const [combo, want] of Object.entries(line)) {
          const r = await ask('digest', { constructs: [{ file: a, circular: false }], enzymes: combo.split('+') })
          must(same(r.results[0].fragments, want.fragments), `${combo}: fragments ${r.results[0].fragments} expected ${want.fragments}`)
        }
      })
      add('digest: an enzyme the app does not know is reported, not read as a non-cutter', async () => {
        const r = await ask('digest', { constructs: [{ file: a }], enzymes: ['EcoRI', 'NotAnEnzymeName'] })
        must(same(r.unknownEnzymes, ['NotAnEnzymeName']) && !r.results[0].nonCutters.includes('NotAnEnzymeName'), 'the unknown name')
      })
      add('compare-digests: the HindIII site that C lacks tells A and C apart', async () => {
        const r = await ask('compare-digests', { constructs: [{ file: a }, { file: `${FIXTURES}synthetic-plasmid-c.gb` }], scope: 'all', withMatrix: true, options: { topN: 5 } })
        must(r.discriminating.includes('HindIII'), 'HindIII is not named as discriminating')
        const row = r.matrix.find((m: any) => m.enzyme === 'HindIII')
        must(row && row.reason === 'absent' && row.perConstruct[1].cuts === 0 && row.perConstruct[0].cuts === 1, 'the HindIII row')
        must(r.combos.length > 0, 'no combination')
      })
      add('enzymes: EcoRI and BsaI have the cuts and overhangs of the literature', async () => {
        const r = await ask('enzymes', { names: ['EcoRI', 'BsaI', 'PstI'] })
        const by = Object.fromEntries(r.enzymes.map((e: any) => [e.name, e]))
        must(by.EcoRI.site === 'GAATTC' && by.EcoRI.topCut === 1 && by.EcoRI.bottomCut === 5 && by.EcoRI.overhang.kind === "5'" && by.EcoRI.overhang.length === 4, 'EcoRI')
        must(by.BsaI.site === 'GGTCTC' && by.BsaI.typeIIS === true && by.BsaI.overhang.length === 4, 'BsaI')
        must(by.PstI.overhang.kind === "3'" && by.PstI.overhang.length === 4, 'PstI')
      })

      add('gel: the page holds the picture of the component of the app, a band for every fragment and the ladder', async () => {
        const answer = await runOperation('gel', { constructs: [{ file: a }], enzymes: ['EcoRI', 'BamHI'], title: 'selftest' })
        if (!answer.ok && answer.error.kind === 'missing-dependency') return `skipped: ${answer.error.message}`
        must(answer.ok, answer.ok ? '' : answer.error.message)
        const r = (answer as { result: { html: string; laneCount: number } }).result
        must(r.laneCount === 1 && r.html.includes('<svg') && r.html.includes('synthetic_a'), 'the lane')
        must((r.html.match(/<rect/g) ?? []).length >= 14 + 3, 'the ladder (14 bands) and the three fragments')
        for (const bp of [720, 830, 1650]) must(r.html.includes(`${bp} bp`), `the band of ${bp} bp`)
      })

      // 5. primers and composition
      add('pcr: the product of the two annotated primers has the length found by a plain search', async () => {
        const r = await ask('pcr', { template: { file: a }, annotatedPrimers: true })
        const product = r.amplicons.find((x: any) => x.forwardPrimer === 'primer-fwd' && x.reversePrimer === 'primer-rev')
        must(!!product && product.length === exp.pcr.productLength, `product ${product?.length} expected ${exp.pcr.productLength}`)
        must(product.forwardSite.position3Prime === exp.pcr.forwardStart + 21 && r.siteCountByPrimer['primer-fwd'] === 1, 'the site of the forward primer')
      })
      add('pcr: a primer that anneals nowhere has no site', async () => {
        const r = await ask('pcr', { template: { file: a }, primersFile: `${FIXTURES}synthetic-primers.fasta` })
        must(r.siteCountByPrimer['primer-nowhere'] === 0 && r.siteCountByPrimer['primer-fwd'] === 1, 'the site counts')
      })
      add('tm: two oligos have the melting temperature of Bio.SeqUtils.MeltingTemp', async () => {
        const r = await ask('tm', { sequences: Object.entries(exp.tm).map(([name, v]) => ({ name, sequence: v.sequence })) })
        for (const row of r.results) must(Math.abs(row.tm - exp.tm[row.name].tm) < 0.05, `${row.name}: ${row.tm} expected ${exp.tm[row.name].tm}`)
      })
      add('gc-profile: the GC content and the lowest and highest window equal the plain count', async () => {
        const r = await ask('gc-profile', { construct: { file: a }, window: 25, columns: 50 })
        must(Math.abs(r.overall - exp.gc.overall) < 1e-9, `overall ${r.overall} expected ${exp.gc.overall}`)
        must(Math.abs(r.lowest.gc - exp.gc.window25Lowest) < 1e-9 && Math.abs(r.highest.gc - exp.gc.window25Highest) < 1e-9, 'the lowest or highest window')
      })
      add('local-structure: sliding-window MFE covers all circular windows and orders lowest <= mean <= highest <= 0', async () => {
        const r = await ask('local-structure', { construct: { file: a }, molecule: 'rna', window: 60, columns: 40 })
        must(r.evaluated === 3200 && r.bands.length > 0 && r.bands.length <= 42, `evaluated ${r.evaluated}, bands ${r.bands.length}`)
        must(r.mean !== null && r.lowest.mfe <= r.mean && r.mean <= r.highest.mfe && r.highest.mfe <= 0, `energies ${r.lowest.mfe}/${r.mean}/${r.highest.mfe}`)
      })
      add('rna-folding: hairpin MFE and ensemble energy match ViennaRNA 2.7.2', async () => {
        const r = await ask('rna-folding', {
          sequence: 'GGGAGAUCGAGCCCAAAAGGGCUCGAUCUCCC',
          molecule: 'rna',
          noLonelyPairs: false,
          temperature: 37,
          withPairs: true,
          withPerBase: true,
        })
        must(r.mfe.dotBracket === '((((((((((((((....))))))))))))))', `MFE structure ${r.mfe.dotBracket}`)
        must(Math.abs(r.mfe.energy - -29.8) < 0.01, `MFE energy ${r.mfe.energy} expected -29.80`)
        must(Math.abs(r.ensemble.energy - -29.81764) < 0.01, `ensemble energy ${r.ensemble.energy} expected -29.82`)
        const outer = r.pairs.find((p: any) => p.i === 1 && p.j === 32)
        must(r.pairs.length === r.pairCount && !!outer && Math.abs(outer.probability - 0.9764048) < 1e-4, 'the 1-based outer base pair probability')
        must(r.perBase.entropy.length === 32 && r.perBase.unpaired.length === 32, 'the per-base arrays')
      })

      // 6. reads
      add('align-reads: the substitution and the deletion are found where they were put', async () => {
        const r = await ask('align-reads', { construct: { file: a }, reads: [{ file: `${FIXTURES}synthetic-reads.fasta` }] })
        const fwd = r.reads.find((x: any) => x.name.includes('forward'))
        const rev = r.reads.find((x: any) => x.name.includes('reverse'))
        must(fwd.strand === 'forward' && fwd.variants.length === 1, 'the forward read')
        const m = fwd.variants[0]
        must(m.type === 'mismatch' && m.position === exp.reads.forward.mismatchPosition && m.referenceBases === exp.reads.forward.reference && m.readBases === exp.reads.forward.read, `the substitution ${JSON.stringify(m)}`)
        must(rev.strand === 'reverse' && rev.variants.length === 1, 'the reverse read')
        const d = rev.variants[0]
        must(d.type === 'deletion' && d.position === exp.reads.reverse.deletionPosition && d.referenceBases === exp.reads.reverse.deletedBase, `the deletion ${JSON.stringify(d)}`)
      })

      add('align-reads: a Sanger trace is trimmed by quality, and the called peak and the second peak are given at the base that differs', async () => {
        const r = await ask('align-reads', { construct: { file: a }, reads: [{ file: `${FIXTURES}synthetic-trace-forward.ab1` }] })
        const read = r.reads[0]
        must(read.strand === 'forward' && read.keptAfterQualityTrim.length < read.rawLength && read.keptAfterQualityTrim.length > 700, 'the trimmed stretch')
        must(read.variants.length === 1 && read.variants[0].position === exp.reads.forward.mismatchPosition, 'the one difference')
        const v = read.variants[0]
        must(v.phred === 40 && v.trace && v.trace.calledBase === exp.reads.forward.read && v.trace.strongestOtherBase === exp.reads.forward.reference && v.trace.otherToCalled === 0.4, `the peaks at the difference ${JSON.stringify(v)}`)
      })

      // 7. coding sequences
      add('codon: the optimized sequence encodes the protein of the reporter CDS', async () => {
        const r = await ask('codon', { construct: { file: a }, feature: 'reporter CDS', strategy: 'max_cai' })
        must(r.proteinUnchanged === true && r.outputProtein === exp.proteins['reporter CDS'], 'the protein')
        must(r.optimizedDna.length === 600 && r.caiAfter !== null && r.caiAfter >= (r.caiBefore ?? 0), 'length or CAI')
      })
      add('silent-mutations: BamHI is removed from a coding sequence with one base and the protein stays', async () => {
        const r = await ask('silent-mutations', { sequence: 'ATGGGATCCAAAGGTTAA', goal: 'remove', motif: 'BamHI' })
        must(r.proposals.length >= 1 && r.proposals[0].changedBases === 1 && r.proposals.every((p: any) => p.proteinUnchanged), 'the proposals')
      })
      add('random: seeded generation is reproducible, keeps exact GC and avoids forbidden sites on both strands', async () => {
        const req = { length: 200, gcPercent: 50, seed: 42, avoid: ['EcoRI', 'BamHI', 'BsaI'], maxHomopolymer: 6 }
        const r1 = await ask('random', req)
        const r2 = await ask('random', req)
        must(r1.sequence === r2.sequence && r1.length === 200 && r1.gcPercent === 50 && r1.unresolved.length === 0 && !r1.gaveUp, 'reproducibility or constraints')
        for (const motif of ['GAATTC', 'GGATCC', 'GGTCTC', 'GAGACC']) must(!r1.sequence.includes(motif), `forbidden motif ${motif} present`)
      })

      // 8. cloning, libraries
      add('plan-cloning: three parts make a Gibson plan whose intended construct is the three stretches in a circle', async () => {
        const r = await ask('plan-cloning', {
          chemistry: 'gibson',
          withSequence: true,
          parts: [1, 2, 3].map((i) => ({ name: `P${i}`, map: `${FIXTURES}synthetic-source-${i}.gb`, feature: `part ${i}` })),
        })
        must(r.targetLength === exp.plan.targetLength && r.targetSequence.length === exp.plan.targetLength, 'the length of the intended construct')
        must(r.status === 'clean' && r.verification.circleEqualsTarget === true, `the plan is ${r.status}: ${JSON.stringify(r.verification.problems)}`)
        must(r.primers.length >= 6, 'the oligos')
      })
      add('plan-cloning: a plan that cannot exist is an error of kind no-plan that says why', async () => {
        const answer = await runOperation('plan-cloning', { chemistry: 'typeIIS', enzymes: ['EcoRI'], parts: [1, 2].map((i) => ({ name: `P${i}`, map: `${FIXTURES}synthetic-source-${i}.gb`, feature: `part ${i}` })) })
        must(!answer.ok && answer.error.kind === 'no-plan' && answer.error.message.length > 0, `answered ${answer.ok ? 'ok' : answer.error.kind}`)
      })
      add('plan-family: two Gibson constructs sharing constant parts reuse oligos across members', async () => {
        const r = await ask('plan-family', {
          chemistry: 'gibson',
          members: [
            {
              name: 'variant-1',
              parts: [
                { name: 'A', map: `${FIXTURES}synthetic-source-1.gb`, feature: 'part 1' },
                { name: 'B', map: `${FIXTURES}synthetic-source-2.gb`, feature: 'part 2' },
                { name: 'C', map: `${FIXTURES}synthetic-source-3.gb`, feature: 'part 3' },
              ],
            },
            {
              name: 'variant-2',
              parts: [
                { name: 'A', map: `${FIXTURES}synthetic-source-1.gb`, feature: 'part 1' },
                { name: 'B', map: `${FIXTURES}synthetic-source-2.gb`, feature: 'part 2' },
                { name: 'C-rev', map: `${FIXTURES}synthetic-source-3.gb`, feature: 'part 3', reversed: true },
              ],
            },
          ],
        })
        must(r.members.length === 2 && r.members.every((m: any) => m.ok && m.plan.status === 'clean'), 'every member has a clean plan')
        must(r.counts.family <= r.counts.alone && r.counts.sharedByAll >= 2, `oligo counts ${JSON.stringify(r.counts)}`)
        must(r.oligos.length === r.counts.family, 'oligo list matches count')
      })
      add('search-library: a feature name is found in the files that carry it', async () => {
        for (const [label, files] of Object.entries(exp.search)) {
          const r = await ask('search-library', { folders: [FIXTURES], query: { mode: 'feature', text: label } })
          const found = [...new Set(r.hits.map((h: any) => h.file))].sort()
          must(same(found, files), `"${label}" found in ${found.join(', ')}; expected ${files.join(', ')}`)
        }
      })
      add('golden-gate: the BsaI kit closes the ring that Bio.Restriction fragments add up to', async () => {
        const parts = ['entry-1', 'entry-2', 'entry-3', 'destination'].map((n) => ({ file: `${FIXTURES}golden-gate-kit/${n}.gb` }))
        const r = await ask('golden-gate', { enzyme: 'BsaI', parts })
        must(r.ring.length === exp.gg.ringLength && r.product.length === exp.gg.ringLength && r.ring.sites === 0, `ring ${r.ring.length} expected ${exp.gg.ringLength}`)
        must(r.ring.placements.length === 4, 'the number of placed fragments')
      })

      // 9. the way out
      add('golden-gate: plasmids that do not close a ring are an error of kind no-ring', async () => {
        const answer = await runOperation('golden-gate', { enzyme: 'BsaI', parts: ['entry-1', 'entry-2'].map((n) => ({ file: `${FIXTURES}golden-gate-kit/${n}.gb` })) })
        must(!answer.ok && answer.error.kind === 'no-ring', `answered ${answer.ok ? 'ok' : answer.error.kind}`)
      })

      add('call: a function of the repository runs with JSON arguments', async () => {
        const r = await ask('call', { module: 'src/util/dna.ts', export: 'revComp', args: ['GGATCC'] })
        must(r.value === 'GGATCC', 'revComp of a palindrome')
        const s = await ask('call', { module: 'src/util/dna.ts', export: 'revComp', args: ['AAGC'] })
        must(s.value === 'GCTT', 'revComp')
      })

      const results: { name: string; status: 'pass' | 'fail' | 'skipped'; detail?: string }[] = []
      await withBaseDirectory(REPOSITORY_ROOT, async () => {
        for (const c of checks) {
          try {
            const note = await c.run()
            if (typeof note === 'string' && note.startsWith('skipped')) results.push({ name: c.name, status: 'skipped', detail: note.replace(/^skipped:?\s*/, '') })
            else results.push({ name: c.name, status: 'pass', ...(typeof note === 'string' && note ? { detail: note } : {}) })
          } catch (e) {
            results.push({ name: c.name, status: 'fail', detail: e instanceof Error ? e.message : String(e) })
          }
        }
      })
      const count = (s: string) => results.filter((r) => r.status === s).length
      const body = { apiVersion: HEADLESS_API_VERSION, appVersion: appVersion(), nodeVersion: process.versions.node, passed: count('pass'), failed: count('fail'), skipped: count('skipped'), checks: results }
      if (body.failed > 0) throw new NoResultError('selftest-failed', `${body.failed} of ${results.length} checks failed: ${results.filter((r) => r.status === 'fail').map((r) => r.name).join('; ')}`, body)
      return body
    },
  }
}
