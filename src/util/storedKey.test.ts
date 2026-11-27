// One localStorage key as a value a view subscribes to (storedKey.ts): the key is the one place the value lives; every write of this page tells every subscriber, a write by another document is
// told by the browser's storage event, and nothing is told once the subscriber has stopped.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { storedKey } from './storedKey'

let store: Map<string, string>
beforeEach(() => {
  store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('a stored key', () => {
  it('reads as the text stored under it, and as nothing where nothing is', () => {
    const k = storedKey('test.key')
    expect(k.read()).toBe('')
    k.write('abc')
    expect(k.read()).toBe('abc')
    expect(store.get('test.key')).toBe('abc')
  })

  it('tells a subscriber after each write, once per write, also for the text that was there, and not after it stopped', () => {
    const k = storedKey('test.key')
    let told = 0
    const stop = k.subscribe(() => told++)
    k.write('a')
    expect(told).toBe(1)
    k.write('a')
    expect(told).toBe(2)
    k.write('b')
    expect(told).toBe(3)
    stop()
    k.write('c')
    expect(told).toBe(3)
  })

  it('tells only the subscribers of its own key', () => {
    const one = storedKey('test.one')
    const two = storedKey('test.two')
    let told = 0
    const stop = two.subscribe(() => told++)
    one.write('x')
    expect(told).toBe(0)
    two.write('y')
    expect(told).toBe(1)
    stop()
  })

  it('does not change who is told when a subscriber stops while it is told', () => {
    const k = storedKey('test.key')
    const calls: string[] = []
    const stopFirst = k.subscribe(() => {
      calls.push('first')
      stopFirst()
    })
    const stopSecond = k.subscribe(() => calls.push('second'))
    k.write('a')
    expect(calls).toEqual(['first', 'second'])
    stopSecond()
  })

  it('is told by the storage event of another document: for its key and for a clear of the storage, not for another key', () => {
    const handlers: ((e: { key: string | null }) => void)[] = []
    vi.stubGlobal('addEventListener', (type: string, fn: (e: { key: string | null }) => void) => type === 'storage' && handlers.push(fn))
    const removed: unknown[] = []
    vi.stubGlobal('removeEventListener', (type: string, fn: unknown) => type === 'storage' && removed.push(fn))
    const k = storedKey('test.key')
    let told = 0
    const stop = k.subscribe(() => told++)
    expect(handlers).toHaveLength(1)
    handlers[0]({ key: 'test.key' })
    expect(told).toBe(1)
    handlers[0]({ key: null })
    expect(told).toBe(2)
    handlers[0]({ key: 'another.key' })
    expect(told).toBe(2)
    stop()
    expect(removed).toEqual([handlers[0]])
  })

  it('works where the page has no storage and no event target', () => {
    vi.stubGlobal('localStorage', undefined)
    const k = storedKey('test.key')
    const stop = k.subscribe(() => undefined)
    expect(() => k.write('a')).not.toThrow()
    expect(k.read()).toBe('')
    stop()
  })
})
