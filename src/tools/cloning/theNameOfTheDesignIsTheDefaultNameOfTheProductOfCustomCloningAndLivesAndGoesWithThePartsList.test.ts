// Requirement of 29.11.2026: sending a design to Custom cloning names the product after the design (the default product name, "Assembly of N parts" until now, and the assembly map), for both methods. The name lives
// with the parts list: set by the hand-over, cleared with Clear, replaced by the next hand-over, kept in the browser's storage with the list. A design that has no title of its own ("Untitled design") names nothing.
// Expected values are written out here (the names and the sequences of the parts), not taken from the code under test.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { blockPartOf } from '../../designer/blockPart'
import { fillBox, makeBox } from '../../designer/designModel'
import { productNameOfDesign, sendDesignToAssembly } from '../../designer/designToAssembly'
import type { Design } from '../../designer/designTypes'
import { addAssemblyPart, clearAssemblyParts, getAssemblyName, getAssemblyParts, removeAssemblyPart, replaceAssemblyParts, resetAssemblyPartsCache } from './assemblyParts'
import { productNameOf } from './cloningViewModel'

const part = (name: string) => ({ name, sequence: 'ACGTACGTAC', source: 'x' })

describe('the name of the parts list', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined, toastr: { success: () => undefined, warning: () => undefined } })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is empty for a list made from the maps, and set by the hand-over of a design, trimmed', () => {
    addAssemblyPart(part('a'))
    expect(getAssemblyName()).toBe('')
    replaceAssemblyParts([part('a'), part('b')], '  Plan A ')
    expect(getAssemblyName()).toBe('Plan A')
  })

  it('stays in the browser\'s storage with the list: a new page reads it again', () => {
    replaceAssemblyParts([part('a'), part('b')], 'Plan A')
    expect(JSON.parse(store.get('seqeditor.assembly.name.v1')!)).toBe('Plan A')
    resetAssemblyPartsCache()
    expect(getAssemblyName()).toBe('Plan A')
    expect(getAssemblyParts()).toHaveLength(2)
  })

  it('is replaced by the next hand-over, and a hand-over of a design without a name takes the old name away', () => {
    replaceAssemblyParts([part('a')], 'Plan A')
    replaceAssemblyParts([part('b'), part('c')], 'Plan B')
    expect(getAssemblyName()).toBe('Plan B')
    replaceAssemblyParts([part('d')], '')
    expect(getAssemblyName()).toBe('')
  })

  it('is cleared with the list: by Clear, by a hand-over of no part, and by taking out the last part', () => {
    replaceAssemblyParts([part('a'), part('b')], 'Plan A')
    clearAssemblyParts()
    expect(getAssemblyName()).toBe('')
    replaceAssemblyParts([part('a')], 'Plan A')
    replaceAssemblyParts([], 'Plan C')
    expect(getAssemblyName()).toBe('')
    const [only] = replaceAssemblyParts([part('a')], 'Plan A')
    removeAssemblyPart(only.id)
    expect(getAssemblyName()).toBe('')
    expect(JSON.parse(store.get('seqeditor.assembly.name.v1')!)).toBe('')
  })

  it('is kept while parts are added to a list that stays or taken out of it', () => {
    const [a] = replaceAssemblyParts([part('a'), part('b')], 'Plan A')
    addAssemblyPart(part('c'))
    expect(getAssemblyName()).toBe('Plan A')
    removeAssemblyPart(a.id)
    expect(getAssemblyName()).toBe('Plan A')
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['b', 'c'])
  })

  it('a list kept from before the names existed has none', () => {
    store.set('seqeditor.assembly.parts.v1', JSON.stringify([{ id: 'p1', name: 'a', sequence: 'ACGT', source: 'x' }]))
    resetAssemblyPartsCache()
    expect(getAssemblyName()).toBe('')
  })
})

describe('the name the product is written under', () => {
  it('is what was typed; else the name of the list; else "Assembly of N parts"; spaces around a name do not count', () => {
    expect(productNameOf('My construct', 'Plan A', 3)).toBe('My construct')
    expect(productNameOf('   ', 'Plan A', 3)).toBe('Plan A')
    expect(productNameOf('', '  Plan A  ', 3)).toBe('Plan A')
    expect(productNameOf('', '', 3)).toBe('Assembly of 3 parts')
    expect(productNameOf('  ', '   ', 1)).toBe('Assembly of 1 parts')
  })
})

describe('the name a design gives', () => {
  const design = (title: string): Design => {
    let d: Design = { designVersion: 1, title, boxes: [makeBox({ id: 'a', name: 'Promoter' }), makeBox({ id: 'b', name: 'CDS' })] }
    d = fillBox(d, 'a', blockPartOf({ name: 'x', sequence: 'ACGTACGTAC', source: 'p: 1-10' }))
    return fillBox(d, 'b', blockPartOf({ name: 'x', sequence: 'GGGGCCCCAA', source: 'p: 11-20' }))
  }

  it('is its title, written as a name a file can have; a design that is not named gives none', () => {
    expect(productNameOfDesign(design('Plan A'))).toBe('Plan A')
    expect(productNameOfDesign(design('  Plan A  '))).toBe('Plan A')
    expect(productNameOfDesign(design('pDC/130: v2?'))).toBe('pDC_130_ v2_')
    expect(productNameOfDesign(design('Untitled design'))).toBe('')
    expect(productNameOfDesign(design('   '))).toBe('')
  })

  describe('and Custom cloning takes it over', () => {
    const store = new Map<string, string>()
    beforeEach(() => {
      store.clear()
      vi.stubGlobal('localStorage', memoryStorage(store))
      vi.stubGlobal('window', { dispatchEvent: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined, toastr: { success: () => undefined, warning: () => undefined } })
      resetAssemblyPartsCache()
    })
    afterEach(() => vi.unstubAllGlobals())

    it('the hand-over names the list after the design, and the product is written under that name', () => {
      expect(sendDesignToAssembly(design('Plan A'))).toBe(2)
      expect(getAssemblyName()).toBe('Plan A')
      expect(productNameOf('', getAssemblyName(), getAssemblyParts().length)).toBe('Plan A')
    })

    it('the next design replaces the name, and a design without a title leaves the product its default name', () => {
      sendDesignToAssembly(design('Plan A'))
      sendDesignToAssembly(design('Plan B'))
      expect(getAssemblyName()).toBe('Plan B')
      sendDesignToAssembly(design('Untitled design'))
      expect(getAssemblyName()).toBe('')
      expect(productNameOf('', getAssemblyName(), getAssemblyParts().length)).toBe('Assembly of 2 parts')
    })
  })
})

describe('the window', () => {
  const src = (f: string) => readFileSync(join(__dirname, f), 'utf8').replace(/\r\n/g, '\n')
  const result = src('PlanResult.tsx')
  const view = src('CloningView.tsx')

  it('writes the product and its assembly map under the one name, for both methods (PlanResult serves Gibson and Type IIS alike)', () => {
    expect(result).toContain('const name = productNameOf(productName, listName, parts.length)')
    expect(result).toContain('api.openFile(`${name}.gb`')
    expect(result).toContain('api.openFile(`${name} assembly map.gb`')
    expect(result).toContain("placeholder={listName || 'Product name'}")
  })

  it('reads the name of the list from its store, and a name typed for an earlier list does not hide the name of the next', () => {
    expect(view).toContain('useSyncExternalStore(list.subscribe, list.getName)') // the list of the window (issue #242)
    expect(view).toContain("if (typedName.forList !== listName) setTypedName({ forList: listName, name: '' })")
    // the guard of this window: it keeps no copy of what a store holds, and no effect that syncs one; its one effect says that the window shows its list (the list a map's add goes to)
    expect(view.match(/useEffect\(/g)).toHaveLength(1)
    expect(view).toContain('useEffect(() => registerAssemblyWindow(list), [list])')
    expect(view).toContain('listName={listName}')
  })
})
