// A part taken from a map remembers the construct it was cut out of: that construct is the molecule the PCR runs on. Whole-app review stage 2, defect [6] of the
// computing core (= cui1-12, cui2-02, cc2-01): a source with one N, a source over a megabase, or a restart after the sources key could not be written left the part
// WITHOUT its template, silently, and the PCRs table went on naming the source as the template, so a plan that tested the 3' ends only inside the part looked as sure
// as one that tested them on the whole plasmid. Now an N does not cost the template (the exact matching never reads an N as a base), and where a part has no template
// the table says "the part itself".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { MAX_TEMPLATE_BASES, addAssemblyPart, getAssemblyParts, resetAssemblyPartsCache } from './assemblyParts'
import { planCloning } from './planCloning'
import { pcrProducts } from './pcrSim'
import { templateLabel } from './cloningViewModel'
import { isFailure, type CloningPlan } from './cloningTypes'

// the open document the "Add to Custom cloning" action reads (the OVE selector module cannot load in the node test environment)
const documents = new Map<string, { sequenceData: { sequence: string; circular: boolean; features: object; primers: object } }>()
vi.mock('../../ove/selectors', () => ({ getSlice: (name: string) => documents.get(name) }))

const store = new Map<string, string>()
let failSources = false
const toasts: string[] = []

beforeEach(() => {
  store.clear()
  failSources = false
  toasts.length = 0
  documents.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failSources && k === 'seqeditor.assembly.sources.v1') throw new Error('QuotaExceededError')
      store.set(k, String(v))
    },
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal('window', { toastr: { success: (m: string) => void toasts.push(m), warning: (m: string) => void toasts.push(m) }, dispatchEvent: () => true })
  resetAssemblyPartsCache()
})
afterEach(() => vi.unstubAllGlobals())

// a plasmid with a 40 bp stretch at the start of the part and once more 200 bp behind it: the 3' end of a primer at the part's start is unique only if the WHOLE plasmid is looked at
const repeat = randomDna(40, 971, ALL_SITES, 0.55)
const partSequence = repeat + randomDna(260, 972, ALL_SITES, 0.55)
const plasmid = randomDna(300, 973, ALL_SITES) + partSequence + randomDna(200, 974, ALL_SITES) + repeat + randomDna(300, 975, ALL_SITES)
const start = 300
const SOURCE_TEXT = 'pDC070: 301-600'
// one base of the source unknown, far from the part; the plasmid the lab holds has a base there
const withN = plasmid.slice(0, 1100) + 'N' + plasmid.slice(1101)
const real = plasmid.slice(0, 1100) + 'A' + plasmid.slice(1101)

function planOfStoredParts() {
  const parts = getAssemblyParts()
  const input = parts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, template: p.template }))
  const plan = planCloning(input, { chemistry: 'gibson', gibson: { stages: 'single' } })
  if (isFailure(plan)) throw new Error('no plan: ' + plan.reason)
  return { parts, plan }
}
const addFillers = () => {
  addAssemblyPart({ name: 'B', sequence: randomDna(700, 981, ALL_SITES), source: 'B' })
  addAssemblyPart({ name: 'C', sequence: randomDna(800, 982, ALL_SITES), source: 'C' })
}
const labelOfFirst = (plan: CloningPlan) => {
  const parts = getAssemblyParts()
  return templateLabel(plan, parts, plan.amplicons.find((a) => a.moleculeId === parts[0].id)!)
}

describe('Add to Custom cloning from a source that holds a base other than A, C, G and T', () => {
  async function addFromMap(whole: string) {
    documents.set('doc-1', { sequenceData: { sequence: whole, circular: true, features: {}, primers: {} } })
    const { addRangeToAssembly } = await import('./addToAssembly')
    await addRangeToAssembly('doc-1', 'pDC070', { start, end: start + partSequence.length - 1 })
  }

  it('keeps the source as the PCR template of the part (control: a clean source does)', async () => {
    await addFromMap(plasmid)
    expect(getAssemblyParts()[0].template?.sequence).toBe(plasmid)
    store.clear()
    resetAssemblyPartsCache()
    await addFromMap(withN)
    expect(getAssemblyParts()[0].template?.sequence).toBe(withN)
  })

  it('plans the primers on the whole plasmid: the 3\' end leaves the stretch the plasmid holds twice, and the pair makes one product on the plasmid', async () => {
    await addFromMap(withN)
    addFillers()
    const { parts, plan } = planOfStoredParts()
    expect(parts[0].template).toBeDefined()
    const amplicon = plan.amplicons.find((a) => a.moleculeId === parts[0].id)!
    const forward = plan.primers.find((p) => p.name === amplicon.primers[0])!
    const reverse = plan.primers.find((p) => p.name === amplicon.primers[1])!
    // the annealing part has to reach past the 40 bp stretch, or the primer would bind at both of its places
    expect(forward.annealing.length).toBeGreaterThan(40)
    expect(pcrProducts(real, true, forward.sequence, reverse.sequence, 12)).toHaveLength(1)
    expect(labelOfFirst(plan)).toBe(SOURCE_TEXT)
  })
})

describe('a part that has no template', () => {
  it('a source over the limit is not kept, and the PCRs table names the part itself as the template', () => {
    const huge = 'ACGT'.repeat(MAX_TEMPLATE_BASES / 4 + 1).slice(0, MAX_TEMPLATE_BASES + 1)
    const part = addAssemblyPart({ name: 'P', sequence: partSequence, source: SOURCE_TEXT, template: { sequence: huge, circular: true, start } })
    expect(part.template).toBeUndefined()
    addFillers()
    const { plan } = planOfStoredParts()
    expect(labelOfFirst(plan)).toBe('the part itself')
  })

  it('a source that could not be stored is gone after a restart, and the PCRs table says so instead of naming it', () => {
    failSources = true
    const part = addAssemblyPart({ name: 'P', sequence: partSequence, source: SOURCE_TEXT, template: { sequence: plasmid, circular: true, start } })
    expect(part.template?.sequence).toBe(plasmid) // before the restart the part still holds it in memory
    addFillers()
    resetAssemblyPartsCache() // the restart: the parts were written, their sources were not
    expect(getAssemblyParts()[0].template).toBeUndefined()
    const { plan } = planOfStoredParts()
    expect(labelOfFirst(plan)).toBe('the part itself')
  })

  it('a part with a template is still named by its source (the part list keeps the source as where it came from)', () => {
    addAssemblyPart({ name: 'P', sequence: partSequence, source: SOURCE_TEXT, template: { sequence: plasmid, circular: true, start } })
    addFillers()
    const { plan } = planOfStoredParts()
    expect(labelOfFirst(plan)).toBe(SOURCE_TEXT)
    expect(getAssemblyParts()[0].source).toBe(SOURCE_TEXT)
  })

  it('a part typed in without a source is its own template', () => {
    addAssemblyPart({ name: 'P', sequence: partSequence, source: '' })
    addFillers()
    const { plan } = planOfStoredParts()
    expect(labelOfFirst(plan)).toBe('the part itself')
  })
})
