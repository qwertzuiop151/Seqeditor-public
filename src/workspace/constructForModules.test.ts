// UI prototype N1 (28.11.2026): with a module window in front, the bar's construct modules act on the construct that window was started
// on, else on the construct used last; they are no longer grey "Open a construct first" while a construct is open.
import { describe, expect, it } from 'vitest'
import { constructForModules } from './constructForModules'

const docs = [
  { id: 'doc-1', kind: 'sequence' },
  { id: 'doc-2', kind: 'sequence' },
  { id: 'doc-3', kind: 'digest-workbench' },
  { id: 'doc-4', kind: 'library-search' },
]

describe('constructForModules', () => {
  it('a construct in front is the answer', () => expect(constructForModules('doc-2', docs, {}, 'doc-1')).toBe('doc-2'))
  it('a module window in front: the construct it was started on', () => expect(constructForModules('doc-3', docs, { 'doc-3': 'doc-1' }, 'doc-2')).toBe('doc-1'))
  it('its construct was closed: the construct used last', () => expect(constructForModules('doc-3', docs, { 'doc-3': 'doc-9' }, 'doc-2')).toBe('doc-2'))
  it('a window started on no construct (Search library): the construct used last', () => expect(constructForModules('doc-4', docs, {}, 'doc-1')).toBe('doc-1'))
  it('no construct open at all: none', () => expect(constructForModules('doc-4', [{ id: 'doc-4', kind: 'library-search' }], {}, 'doc-1')).toBeNull())
  it('nothing in front, a construct used last still open: that one', () => expect(constructForModules(null, docs, {}, 'doc-2')).toBe('doc-2'))
})
