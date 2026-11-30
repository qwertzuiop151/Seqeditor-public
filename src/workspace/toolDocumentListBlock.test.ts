// The list-level values of a saved tool window as ONE named block next to the parts (workspace/toolDocumentListBlock.ts): written and read from one table of members, so that a value added later (the name of
// the list, the default for "annotate parts" of the Designer branch) is a line in that table and no change of the file's layout. The three-member table below stands for the window after that merge.
import { describe, expect, it } from 'vitest'
import { listBlockLines, listBlockOf, listBlockSnapshot, readListBlock, type ListMembers } from './toolDocumentListBlock'

type Today = { productName: string }
const TODAY: ListMembers<Today> = { productName: { default: '', changed: 'Product name changed' } }

type Later = { name: string; annotateParts: boolean; productName: string }
const LATER: ListMembers<Later> = {
  name: { default: '', changed: 'List name changed' },
  annotateParts: { default: true, changed: 'Annotate parts changed' },
  productName: { default: '', changed: 'Product name changed' },
}

const refuse = (what: string): never => {
  throw new Error(`refused (${what})`)
}
const refusal = (run: () => unknown): string | null => {
  try {
    run()
  } catch (e) {
    return (e as Error).message
  }
  return null
}

describe('the block of a file', () => {
  it('holds every member of the table in the order of the table, a member the window did not give at its default', () => {
    expect(Object.keys(listBlockOf(LATER, { productName: 'P' }))).toEqual(['name', 'annotateParts', 'productName'])
    expect(listBlockOf(LATER, { productName: 'P' })).toEqual({ name: '', annotateParts: true, productName: 'P' })
    expect(listBlockOf(LATER, { annotateParts: false })).toEqual({ name: '', annotateParts: false, productName: '' })
    expect(listBlockOf(TODAY, { productName: 'x' })).toEqual({ productName: 'x' })
  })

  it('is read back as written, through JSON', () => {
    const block = listBlockOf(LATER, { name: 'My design', annotateParts: false, productName: 'P' })
    expect(readListBlock(LATER, JSON.parse(JSON.stringify(block)), refuse)).toEqual(block)
  })

  it('a file saved before a member existed is a complete file: the member reads as its default (a file of today, read by the table of later)', () => {
    const fileOfToday = JSON.parse(JSON.stringify(listBlockOf(TODAY, { productName: 'P' })))
    expect(readListBlock(LATER, fileOfToday, refuse)).toEqual({ name: '', annotateParts: true, productName: 'P' })
  })

  it('a member the table does not know is not read (a file of later, read by the table of today)', () => {
    const fileOfLater = JSON.parse(JSON.stringify(listBlockOf(LATER, { name: 'n', annotateParts: false, productName: 'P' })))
    expect(readListBlock(TODAY, fileOfLater, refuse)).toEqual({ productName: 'P' })
  })

  it('a block that is missing or not an object is refused, and so is a member of another type than its default', () => {
    expect(refusal(() => readListBlock(LATER, undefined, refuse))).toBe('refused (list)')
    expect(refusal(() => readListBlock(LATER, 'x', refuse))).toBe('refused (list)')
    expect(refusal(() => readListBlock(LATER, [], refuse))).toBe('refused (list)')
    expect(refusal(() => readListBlock(LATER, null, refuse))).toBe('refused (list)')
    expect(refusal(() => readListBlock(LATER, { annotateParts: 'yes' }, refuse))).toBe('refused (list: annotateParts)')
    expect(refusal(() => readListBlock(LATER, { name: 3 }, refuse))).toBe('refused (list: name)')
    expect(refusal(() => readListBlock(LATER, { productName: null }, refuse))).toBe('refused (list: productName)')
  })

  it('a false boolean is a value, not a missing one', () => {
    expect(readListBlock(LATER, { annotateParts: false }, refuse).annotateParts).toBe(false)
    expect(listBlockOf(LATER, { annotateParts: false }).annotateParts).toBe(false)
  })
})

describe('what the unsaved-changes guard reads of the block', () => {
  it('is per member the line the close question shows when it changes, and its value', () => {
    expect(listBlockSnapshot(LATER, { name: 'n', annotateParts: true, productName: 'P' })).toEqual([
      ['List name changed', 'n'],
      ['Annotate parts changed', true],
      ['Product name changed', 'P'],
    ])
  })

  it('names the members that differ, in the order of the table, and nothing for equal blocks', () => {
    const before = listBlockSnapshot(LATER, { name: 'n', annotateParts: true, productName: 'P' })
    expect(listBlockLines(before, before)).toEqual([])
    expect(listBlockLines(before, listBlockSnapshot(LATER, { name: 'n', annotateParts: false, productName: 'Q' }))).toEqual(['Annotate parts changed', 'Product name changed'])
    expect(listBlockLines(before, listBlockSnapshot(LATER, { name: 'm', annotateParts: true, productName: 'P' }))).toEqual(['List name changed'])
  })
})
