// UI prototype N3 (28.11.2026): the Digest header button says it leads to the comparison of plasmids.
import { expect, it } from 'vitest'
import { plasmidsButtonLabel } from './digestWorkbench'

it('one plasmid: Add plasmids to compare…; several: Change plasmids…', () => {
  expect(plasmidsButtonLabel(1)).toBe('Add plasmids to compare…')
  expect(plasmidsButtonLabel(0)).toBe('Add plasmids to compare…')
  expect(plasmidsButtonLabel(3)).toBe('Change plasmids…')
})
