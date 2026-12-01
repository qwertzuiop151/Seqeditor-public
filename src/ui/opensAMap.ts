// ONE sign for every button that opens a construct in a window of its own, with its maps (his wish of 01.12.2026: "ein einheitliches Symbol dafuer, dass es eine Karte oeffnet"). It is the stylised plasmid, a ring
// with one feature arrow, that the cloning modules carry in the Tools menu (issue #183; the mask is drawn in index.css as `.app-icon-plasmid`, which takes the colour of the text like the icon font does, so it
// reads on the blue button and on the ordinary one alike). Before, "Open as new sequence" had a document icon, and "Open product", "Open assembly map", "Open as new construct" and "Open as sequence" none.
// The class replaces any other icon class of the button (an icon class and this one both draw `::before`). The buttons that use it are listed by the guard `opensAMapGuard.test.ts`; a new button that opens a
// construct takes it from here.
export const OPENS_A_MAP_CLASS = 'app-icon-plasmid'

/** The class list of a button that opens a construct with its maps: `className` (from `stepButton` or written out, without an icon class) and the plasmid sign. */
export const opensAMap = (className: string): string => `${className} ${OPENS_A_MAP_CLASS}`
