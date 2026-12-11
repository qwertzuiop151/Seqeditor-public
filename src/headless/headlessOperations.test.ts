// The operations of the headless harness on the fixtures of the repository: every operation answers its own example in the form it states, wrong requests are refused with their field named, the
// answers equal numbers derived by Biopython (src/fixtures/headless/expected-by-biopython.json), and the self test passes.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { installHeadlessEnvironment, withBaseDirectory } from './headlessEnvironment'
import { differencesFromSnapshot } from './headlessContractSnapshot'
import { HEADLESS_API_VERSION } from './headlessContract'

const ROOT = resolve(__dirname, '../..')
const FIX = 'src/fixtures/headless/'
const expected = JSON.parse(readFileSync(resolve(ROOT, FIX, 'expected-by-biopython.json'), 'utf8'))

type Api = typeof import('./headlessApi')
let api: Api

beforeAll(async () => {
  installHeadlessEnvironment()
  api = await import('./headlessApi')
})

const ask = (op: string, request: unknown) => withBaseDirectory(ROOT, () => api.runOperation(op, request))

describe('every operation answers its own example in the form it states', () => {
  it('lists the operations of the contract', () => {
    const names = api.operations.map((o) => o.name)
    for (const must of ['info', 'selftest', 'read', 'write-genbank', 'enzymes', 'digest', 'compare-digests', 'gel', 'pcr', 'tm', 'gc-profile', 'local-structure', 'rna-folding', 'plan-cloning', 'plan-family', 'align-reads', 'codon', 'silent-mutations', 'random', 'search-library', 'golden-gate', 'exports', 'call']) {
      expect(names, must).toContain(must)
    }
    expect(new Set(names).size).toBe(names.length)
  })

  for (const name of ['info', 'read', 'write-genbank', 'enzymes', 'digest', 'compare-digests', 'pcr', 'tm', 'gc-profile', 'local-structure', 'rna-folding', 'plan-cloning', 'plan-family', 'align-reads', 'codon', 'silent-mutations', 'random', 'search-library', 'golden-gate', 'exports', 'call']) {
    it(`${name}`, async () => {
      const op = api.operations.find((o) => o.name === name)!
      const answer = await ask(name, op.example)
      expect(answer.ok, JSON.stringify(answer)).toBe(true)
      expect(answer.apiVersion).toBe(HEADLESS_API_VERSION)
      expect(answer.operation).toBe(name)
    })
  }

  it('the forms are those of the pin of the contract', () => {
    const pinned = JSON.parse(readFileSync(resolve(ROOT, FIX, 'headless-contract-snapshot.json'), 'utf8'))
    expect(differencesFromSnapshot(api.operations, HEADLESS_API_VERSION, pinned)).toEqual([])
  })
})

describe('a wrong request is refused with the field named, and never throws', () => {
  it('an unknown operation names the operations there are', async () => {
    const a = await ask('digests', {})
    expect(a).toMatchObject({ ok: false, error: { kind: 'unknown-operation' } })
    expect(api.exitCodeOf(a)).toBe(2)
    expect((a as { error: { message: string } }).error.message).toContain('digest')
  })
  it('an unknown field and a missing field', async () => {
    const unknown = await ask('digest', { constructs: [{ file: `${FIX}synthetic-plasmid-a.gb` }], enzymes: ['EcoRI'], groups: [] })
    expect(unknown).toMatchObject({ ok: false, error: { kind: 'unknown-field' } })
    const missing = await ask('digest', { constructs: [{ file: `${FIX}synthetic-plasmid-a.gb` }] })
    expect(missing).toMatchObject({ ok: false })
    expect((missing as { error: { message: string } }).error.message).toContain('request.enzymes: required, missing')
  })
  it('a file that is not there', async () => {
    const a = await ask('read', { file: `${FIX}no-such-file.gb` })
    expect(a).toMatchObject({ ok: false, error: { kind: 'file-not-found' } })
    expect(api.exitCodeOf(a)).toBe(2)
  })
  it('two ways to name a construct at once', async () => {
    const a = await ask('digest', { constructs: [{ file: `${FIX}synthetic-plasmid-a.gb`, sequence: 'ACGT' }], enzymes: ['EcoRI'] })
    expect(a).toMatchObject({ ok: false })
    expect(api.exitCodeOf(a)).toBe(2)
  })
  it('a file that is no construct is an answer of "no" (exit 1), not a crash', async () => {
    const a = await ask('read', { text: 'this is not a sequence file at all', fileName: 'notes.gb' })
    expect(a.ok).toBe(false)
    expect(api.exitCodeOf(a)).toBe(1)
  })
})

describe('the answers equal the numbers Biopython derived from the same files', () => {
  it('the fragments of plasmid A, ring and line', async () => {
    for (const [combo, want] of Object.entries(expected.digest['synthetic-plasmid-a.gb'].ring as Record<string, { fragments: number[] }>)) {
      const a = await ask('digest', { constructs: [{ file: `${FIX}synthetic-plasmid-a.gb` }], enzymes: combo.split('+') })
      expect((a as { result: { results: { fragments: number[] }[] } }).result.results[0].fragments, combo).toEqual(want.fragments)
    }
    for (const [combo, want] of Object.entries(expected.digest['synthetic-plasmid-a.gb'].line as Record<string, { fragments: number[] }>)) {
      const a = await ask('digest', { constructs: [{ file: `${FIX}synthetic-plasmid-a.gb`, circular: false }], enzymes: combo.split('+') })
      expect((a as { result: { results: { fragments: number[] }[] } }).result.results[0].fragments, `line ${combo}`).toEqual(want.fragments)
    }
  })
  it('the product of the two primers of plasmid A', async () => {
    const a = (await ask('pcr', { template: { file: `${FIX}synthetic-plasmid-a.gb` }, annotatedPrimers: true })) as { result: { amplicons: { length: number }[] } }
    expect(a.result.amplicons.map((x) => x.length)).toContain(expected.pcr.productLength)
  })
  it('the melting temperatures', async () => {
    const a = (await ask('tm', { sequences: Object.entries(expected.tm as Record<string, { sequence: string }>).map(([name, v]) => ({ name, sequence: v.sequence })) })) as { result: { results: { name: string; tm: number }[] } }
    for (const r of a.result.results) expect(r.tm).toBeCloseTo(expected.tm[r.name].tm, 1)
  })
  it('the ring of the BsaI kit', async () => {
    const a = (await ask('golden-gate', { enzyme: 'BsaI', parts: ['entry-1', 'entry-2', 'entry-3', 'destination'].map((n) => ({ file: `${FIX}golden-gate-kit/${n}.gb` })) })) as { result: { ring: { length: number } } }
    expect(a.result.ring.length).toBe(expected.gg.ringLength)
  })
})

describe('what the harness refuses to do', () => {
  it('"call" does not reach outside the repository or into node_modules', async () => {
    for (const module of ['../outside.ts', '/etc/passwd', 'node_modules/react/index.js']) {
      const a = await ask('call', { module, export: 'x' })
      expect(a, module).toMatchObject({ ok: false })
      expect(api.exitCodeOf(a), module).toBe(2)
    }
  })
  it('"call" says it is not stable', async () => {
    const a = await ask('call', { module: 'src/util/dna.ts', export: 'revComp', args: ['AAGC'] })
    expect(a).toMatchObject({ ok: true, stable: false, result: { value: 'GCTT' } })
  })
  it('the PCR refuses an exact match shorter than the floor', async () => {
    const a = await ask('pcr', { template: { sequence: 'ACGTACGTACGTACGTAAAACCCCGGGGTTTT' }, primers: [{ name: 'p', sequence: 'ACGTACGTAC' }], k: 6 })
    expect(a).toMatchObject({ ok: false, error: { kind: 'bad-request' } })
  })
  it('plan-cloning no longer takes "groups" (the planners choose the grouping)', async () => {
    const a = await ask('plan-cloning', { chemistry: 'gibson', groups: [['A', 'B']], parts: [] })
    expect(a).toMatchObject({ ok: false })
    expect((a as { error: { message: string } }).error.message).toContain('groups')
  })
  it('rna-folding refuses sequences shorter than 5 nt and out-of-range temperatures, and folds a construct region', async () => {
    const short = await ask('rna-folding', { sequence: 'GAAA' })
    expect(short).toMatchObject({ ok: false, error: { kind: 'bad-request' } })
    expect(api.exitCodeOf(short)).toBe(2)
    const hot = await ask('rna-folding', { sequence: 'GGGGGAAAACCCCC', temperature: 250 })
    expect(hot).toMatchObject({ ok: false, error: { kind: 'bad-request' } })
    expect(api.exitCodeOf(hot)).toBe(2)
    const region = await ask('rna-folding', { construct: { file: `${FIX}synthetic-plasmid-a.gb` }, range: [401, 460], molecule: 'dna', temperature: 25 })
    expect(region).toMatchObject({ ok: true, result: { length: 60, molecule: 'dna', temperature: 25 } })
  })
  it('plan-family refuses fewer than two members and returns no-plan when no member can be planned', async () => {
    const one = await ask('plan-family', {
      chemistry: 'gibson',
      members: [{ name: 'only', parts: [{ name: 'A', map: `${FIX}synthetic-source-1.gb`, feature: 'part 1' }, { name: 'B', map: `${FIX}synthetic-source-2.gb`, feature: 'part 2' }] }],
    })
    expect(one).toMatchObject({ ok: false, error: { kind: 'bad-request' } })
    expect(api.exitCodeOf(one)).toBe(2)
    const impossible = await ask('plan-family', {
      chemistry: 'typeIIS',
      enzymes: ['EcoRI'],
      members: [
        { name: 'm1', parts: [1, 2].map((i) => ({ name: `P${i}`, map: `${FIX}synthetic-source-${i}.gb`, feature: `part ${i}` })) },
        { name: 'm2', parts: [1, 2].map((i) => ({ name: `P${i}`, map: `${FIX}synthetic-source-${i}.gb`, feature: `part ${i}`, reversed: i === 2 })) },
      ],
    })
    expect(impossible).toMatchObject({ ok: false, error: { kind: 'no-plan' } })
    expect(api.exitCodeOf(impossible)).toBe(1)
  })
  it('local-structure refuses out-of-range window sizes and evaluates linear windows cleanly', async () => {
    const bad = await ask('local-structure', { construct: { file: `${FIX}synthetic-plasmid-a.gb` }, window: 2 })
    expect(bad).toMatchObject({ ok: false, error: { kind: 'bad-request' } })
    expect(api.exitCodeOf(bad)).toBe(2)
    const lin = await ask('local-structure', { construct: { file: `${FIX}synthetic-plasmid-a.gb`, circular: false }, window: 60, columns: 10, withWindows: true })
    expect(lin).toMatchObject({ ok: true, result: { circular: false, evaluated: 3200 - 60 + 1 } })
    expect((lin as { result: { energies: number[] } }).result.energies).toHaveLength(3200 - 60 + 1)
  })
  it('random refuses invalid length/GC/avoid tokens and reproduces seeded output', async () => {
    const badLen = await ask('random', { length: 0 })
    expect(badLen).toMatchObject({ ok: false, error: { kind: 'bad-request' } })
    const badMotif = await ask('random', { length: 50, avoid: ['AT'] })
    expect(badMotif).toMatchObject({ ok: false, error: { kind: 'bad-request' } })
    const a = await ask('random', { length: 120, gcPercent: 40, seed: 7, avoid: ['EcoRI'] })
    const b = await ask('random', { length: 120, gcPercent: 40, seed: 7, avoid: ['EcoRI'] })
    expect(a).toEqual(b)
    expect((a as { result: { sequence: string } }).result.sequence).not.toContain('GAATTC')
  })
})

describe('the self test', () => {
  it('passes on this checkout', async () => {
    if (!existsSync(resolve(ROOT, FIX, 'expected-by-biopython.json'))) return
    const a = (await ask('selftest', {})) as { ok: boolean; result?: { failed: number; passed: number }; error?: { message: string } }
    expect(a.ok, a.error?.message).toBe(true)
    expect(a.result!.failed).toBe(0)
    expect(a.result!.passed).toBeGreaterThan(30)
  }, 120_000)
})
