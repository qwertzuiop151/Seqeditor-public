// The parts the user has collected for a custom assembly: stretches taken from maps (a selection, a feature), each with the annotations of its source. The ORDER is the order of the parts in the finished circle.
//
// This file is the one door to them: what a part IS, how it is stored and made is `assemblyPartModel.ts`; the LIST that holds parts, one per Custom cloning window plus the one that is remembered
// between sessions in localStorage, and the functions that act on the list of the window used last, is `assemblyList.ts`. Since issue #242 a Custom cloning window has a list of its own and
// several windows can be open at once; code outside a window (a map's right-click menu, the hand-over of a design) acts on the list of the window used last, through the functions below.
export * from './assemblyPartModel'
export * from './assemblyList'
