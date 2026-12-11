// Issue #255: the Family tab can set the cloning method (Type IIS, Gibson, Type IIS + Gibson) for every construct in the family at once, and reports 'mixed' when members differ.
import { describe, expect, it } from 'vitest'
import type { CloningDocument } from './cloningDocument'
import { familyMethodOf, withMethodForAll, type FamilyState } from './cloningFamily'

const doc = (method: CloningDocument['method'], steps: CloningDocument['steps'] = 'auto'): CloningDocument => ({
  parts: [],
  method,
  steps,
  enzymes: null,
  overhangs: {},
  junctionEnzymes: {},
  list: { name: '', annotateParts: true, productName: '' },
  oligoNames: {},
  plan: null,
})

describe('global cloning method on the Family tab (issue #255)', () => {
  it('reports the shared method when all members agree and mixed when they differ', () => {
    expect(familyMethodOf([{ doc: doc('gibson') }, { doc: doc('gibson') }])).toBe('gibson')
    expect(familyMethodOf([{ doc: doc('gibson') }, { doc: doc('typeIIS') }])).toBe('mixed')
  })

  it('switches every member document and queued job to the chosen method, resetting one-pot steps when leaving Type IIS', () => {
    const state: FamilyState = {
      activeId: 'm1',
      members: [
        { id: 'm1', name: 'Construct 1', doc: doc('typeIIS', 'one-pot'), job: { parts: [], options: { chemistry: 'typeIIS', typeIIS: { stages: 'one-pot', enzymes: ['BsaI'] }, gibson: { stages: 'auto' } } } },
        { id: 'm2', name: 'Construct 2', doc: doc('hybrid', 'auto'), job: { parts: [], options: { chemistry: 'hybrid', typeIIS: { stages: 'auto', enzymes: ['BsaI'] }, gibson: { stages: 'auto' } } } },
      ],
    }
    const next = withMethodForAll(state, { doc: state.members[0].doc, job: state.members[0].job }, 'gibson')
    expect(familyMethodOf(next.members)).toBe('gibson')
    expect(next.members.map((m) => m.doc.method)).toEqual(['gibson', 'gibson'])
    expect(next.members[0].doc.steps).toBe('auto')
    expect(next.members.map((m) => m.job?.options.chemistry)).toEqual(['gibson', 'gibson'])
  })
})
