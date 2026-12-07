// The shape language, the exit codes and the pin of the headless harness's contract.
import { describe, expect, it } from 'vitest'
import { EXIT_BAD_REQUEST, EXIT_CRASH, EXIT_NO_RESULT, EXIT_OK, answerError, answerOk, exitCodeOf, violationsOfShape, type HeadlessOperation } from './headlessContract'
import { differencesFromSnapshot, snapshotOf } from './headlessContractSnapshot'

describe('violationsOfShape: a value has the shape or the differences are named with their path', () => {
  it('accepts a value of the shape and names a missing field', () => {
    const shape = { name: 'string', 'note?': 'string', n: 'integer' }
    expect(violationsOfShape({ name: 'a', n: 3 }, shape, 'x')).toEqual([])
    expect(violationsOfShape({ name: 'a' }, shape, 'x')).toEqual(['x.n: required, missing'])
  })
  it('refuses a field outside the shape, and takes any other key where the shape says "*"', () => {
    expect(violationsOfShape({ a: 1, b: 2 }, { a: 'integer' }, 'x')).toEqual(['x.b: not a field of this form'])
    expect(violationsOfShape({ a: 1, b: 2 }, { '*': 'integer' }, 'x')).toEqual([])
    expect(violationsOfShape({ a: 1, b: 'two' }, { '*': 'integer' }, 'x')).toEqual(['x.b: expected integer, got string'])
  })
  it('tells an integer from a number, reads unions and enums, and names the element of a list', () => {
    expect(violationsOfShape(1.5, 'integer', 'v')).toEqual(['v: expected integer, got number'])
    expect(violationsOfShape(1.5, 'number', 'v')).toEqual([])
    expect(violationsOfShape(null, 'string|null', 'v')).toEqual([])
    expect(violationsOfShape('c', 'enum:a,b', 'v')).toEqual(['v: expected one of a, b, got "c"'])
    expect(violationsOfShape([1, 'x', 3], ['integer'], 'v')).toEqual(['v[1]: expected integer, got string'])
  })
  it('treats a field that is undefined as absent (JSON drops it)', () => {
    expect(violationsOfShape({ a: undefined }, { 'a?': 'string' }, 'x')).toEqual([])
    expect(violationsOfShape({ a: undefined }, { a: 'string' }, 'x')).toEqual(['x.a: required, missing'])
  })
  it('rejects NaN and Infinity as numbers', () => {
    expect(violationsOfShape(Number.NaN, 'number', 'v')).toHaveLength(1)
    expect(violationsOfShape(Number.POSITIVE_INFINITY, 'number', 'v')).toHaveLength(1)
  })
})

describe('the answer and its exit code', () => {
  it('maps ok to 0, a wrong request to 2, a "no" to 1 and a crash to 3', () => {
    expect(exitCodeOf(answerOk('x', {}))).toBe(EXIT_OK)
    expect(exitCodeOf(answerError('x', { kind: 'bad-request', message: 'm' }))).toBe(EXIT_BAD_REQUEST)
    expect(exitCodeOf(answerError('x', { kind: 'unknown-operation', message: 'm' }))).toBe(EXIT_BAD_REQUEST)
    expect(exitCodeOf(answerError('x', { kind: 'file-not-found', message: 'm' }))).toBe(EXIT_BAD_REQUEST)
    expect(exitCodeOf(answerError('x', { kind: 'no-plan', message: 'm' }))).toBe(EXIT_NO_RESULT)
    expect(exitCodeOf(answerError('x', { kind: 'crash', message: 'm' }))).toBe(EXIT_CRASH)
  })
  it('marks an answer of an operation that is not stable', () => {
    expect(answerOk('call', 1, false)).toMatchObject({ stable: false })
    expect(answerOk('digest', 1)).not.toHaveProperty('stable')
  })
})

describe('the pin of the contract', () => {
  const op = (name: string, response: HeadlessOperation['response']): HeadlessOperation => ({ name, summary: '', stable: true, request: {}, response, example: {}, notes: [], run: () => null })
  const pinned = snapshotOf([op('a', { x: 'integer' })], 1)

  it('holds for forms that are the pinned ones, whatever the order of the keys', () => {
    expect(differencesFromSnapshot([op('a', { x: 'integer' })], 1, pinned)).toEqual([])
    expect(differencesFromSnapshot([op('a', { y: 'string', x: 'integer' })], 1, snapshotOf([op('a', { x: 'integer', y: 'string' })], 1))).toEqual([])
  })
  it('names a changed result form and demands a new version for it', () => {
    const d = differencesFromSnapshot([op('a', { x: 'string' })], 1, pinned)
    expect(d.join(' ')).toMatch(/result form of "a" differs/)
    expect(d.join(' ')).toMatch(/raised HEADLESS_API_VERSION/)
  })
  it('names an operation that is gone, and one that is not pinned yet', () => {
    expect(differencesFromSnapshot([], 1, pinned).join(' ')).toMatch(/"a" of the pin is gone/)
    expect(differencesFromSnapshot([op('a', { x: 'integer' }), op('b', {})], 1, pinned).join(' ')).toMatch(/"b" is not in the pin/)
  })
  it('names a version that moved without its pin', () => {
    expect(differencesFromSnapshot([op('a', { x: 'integer' })], 2, pinned).join(' ')).toMatch(/pin is of version 1/)
  })
})
