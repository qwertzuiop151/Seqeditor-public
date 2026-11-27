// The switch for a module that is built but must not reach anybody yet. A RELEASE build leaves such a module out entirely; a DEV build
// includes it: `VITE_DEV_MODULES=1 bash scripts/package-electron-manual.sh` (its version then reads "-dev", see vite.config.ts).
// CURRENTLY NO MODULE IS GATED: on 2026-10-29 Custom cloning went into the one version, marked "work in progress" (moduleCatalog.ts `wip`),
// because two versions (one to use, one for the others) were more than the lab wanted to handle. A module that is released unfinished is
// marked, not hidden; this switch stays for the day a module is not even fit to be seen.
export const DEV_MODULES: boolean = import.meta.env.VITE_DEV_MODULES === '1'
