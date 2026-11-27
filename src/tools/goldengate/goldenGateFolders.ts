// The folders of the Golden Gate assembly window are a set of their own: the plasmids that fit one another (the kit's modules and
// destination vectors) live together in a folder of their own, and the general plasmid folders that Quick-open and Search library
// share would bury them under every other construct. 2026-10-25: Golden Gate assembly explicitly does NOT reuse the general plasmid folders
// that already exist; that would be a bad idea. Nothing is carried over from the general set,
// not even as a first value: the set starts empty and the window's first step is to choose the folder.
export const GOLDEN_GATE_FOLDERS_KEY = 'goldenGateFolders'
