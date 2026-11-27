// OVE's dependency chain references Node's `global`, which is undefined in the
// browser. This MUST be imported before any @teselagen/ove-adjacent import
// resolves (see src/main.tsx) — otherwise the app white-screens with
// "Uncaught ReferenceError: global is not defined" (RESEARCH §Q2 gotcha 1).
;(window as any).global ||= window

// issue #44: PRESERVE non-standard GenBank feature types. OVE's
// tidyUpAnnotation (runs on every ingest via tidyUpSequenceData) validates each
// annotation's `type` against its built-in feature-type list and SILENTLY rewrites
// anything not on it to `misc_feature`. That list has `primer_bind` but NOT
// `PCR_primer` — so SeqBuilder's PCR_primer oligos (e.g. all 35 in pDC126f.sbd) lost
// their type and showed as misc_feature, even though our .sbd parser reads them
// correctly. OVE's documented escape hatch is this global flag, read at tidy time:
// with it set, unknown-but-valid types (PCR_primer, and any other SeqBuilder type)
// pass through untouched — in the editor AND in the GenBank the editor writes. Set
// before any editor tidies (this module loads first).
;(window as any).tg_allowNonStandardGenbankTypes = true
