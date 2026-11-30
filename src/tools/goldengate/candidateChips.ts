// What a candidate chip of the Golden Gate window says besides the plasmid it names (UI prototype P11, a project rule). The chips under "Missing: G to A", "After C" and "Before A" carried the plasmid
// name only, and what the fragment holds stood in a tooltip: the first-time user chooses among names such as "019 (pGGC015)" without knowing what they are. Pure, so it is tested without the window.
import type { IndexedFragment } from './fragmentIndex'

/** How many annotation names a chip shows after the plasmid. Two: enough to tell a promoter from a CDS, short enough for a row of 14 chips. */
export const CHIP_CONTENT_NAMES = 2

/** The annotation names of a fragment as the chip prints them ("monomeric derivative of DsRed", "NOS terminator"); empty for a fragment that holds none. */
export const chipContent = (f: Pick<IndexedFragment, 'contains'>, max = CHIP_CONTENT_NAMES): string => f.contains.slice(0, max).join(', ')
