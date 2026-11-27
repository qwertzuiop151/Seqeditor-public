// OGDRAW (OrganellarGenomeDRAW 1.1.1, GeneMap by Marc Lohse and Oliver Drechsel, MPI of Molecular Plant Physiology; Perl, under the
// Artistic licence) translated into SeqEditor's code: circular and linear gene maps as a drawing model (ogdrawModel.ts) plus an SVG
// renderer. Checked primitive by primitive against the original Perl in WSL (dev/ogdraw/). No user interface and no PowerPoint yet.
export { drawCircularMap, type CircularOptions, type CircularResult } from './ogdrawCircular'
export { drawLinearMap, type LinearOptions, type LinearResult } from './ogdrawLinear'
export { ogdrawToSvg } from './ogdrawSvg'
export { ogdrawRecordFromMapInput, ogdrawRecordFromSequenceData, parseGenbankLocation, type OgdrawRecord, type OgdrawFeature } from './ogdrawRecord'
export { CHONDRIOME_CLASSES, DEFAULT_CLASSES, PLASTOME_CLASSES, guessOrganelle, type Organelle } from './ogdrawClasses'
export type { OgdrawDrawing, OgdrawPrim } from './ogdrawModel'
export { curveCircularLabels } from './ogdrawCurvedLabels'
export { straightenLinearLabels } from './ogdrawLinearLabels'
