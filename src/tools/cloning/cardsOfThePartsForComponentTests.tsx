// For the component tests of Custom cloning that are about what a part CARD carries (its switch, its name, how it is made): the card of every part at once, as the rows of the list were before the ring, wired to the same
// store. The ring itself shows one card at a time (the part picked or pointed at); the tests of that are in theRingOfTheCustomCloningPartsIs...test.ts and the harness dev/harness/ui-review-custom-cloning-ring-states.mjs.
import { createElement } from 'react'
import type { AssemblyPart } from './assemblyParts'
import type { Chemistry } from './planCloning'
import { PartCard } from './PartsColumn'

export function CardsOfTheParts({ parts, chemistry = 'typeIIS' }: { parts: AssemblyPart[]; chemistry?: Chemistry }) {
  return createElement(
    'div',
    null,
    parts.map((p, i) => createElement(PartCard, { key: p.id, part: p, index: i, count: parts.length, host: undefined, chemistry, onRemove: () => undefined })),
  )
}
