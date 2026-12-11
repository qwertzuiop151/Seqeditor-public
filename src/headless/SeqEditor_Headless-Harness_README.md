SeqEditor headless harness: runs the logic of SeqEditor without a window (server, agent, CI), with named operations, a versioned answer and a contract test.

# SeqEditor headless harness

The harness runs the functions that the SeqEditor windows call (reading and writing constructs, digests, PCR, cloning plans, read alignment, codon optimization, library search, Golden Gate assembly) from a command line or from a script, without Electron, a window or a bundler. It is part of the repository and is checked by it: a change of the form of an answer comes with a new version number and a new pin, and `selftest` shows on any machine whether the contract holds there.

```
node scripts/seqeditor-headless.mjs <operation> [<request.json> | -] [--text] [--compact]
node scripts/seqeditor-headless.mjs info          # every operation with its request form, result form and an example
node scripts/seqeditor-headless.mjs selftest      # exit code 0: the contract holds on this machine
```

No flag is needed. Node reads the `.ts` files itself (type stripping, on by default from Node 22.18 and in Node 24); the script registers the one thing Node does not do, the resolution of the extensionless imports of the repository (`dev/node-ts/ts-ext-resolver.mjs`). Measured on Node 22.23.1 and Node 24.14.0.

## The answer

Every call prints one JSON document to standard output, and nothing else:

```json
{ "apiVersion": 1, "operation": "digest", "ok": true, "result": { } }
{ "apiVersion": 1, "operation": "plan-cloning", "ok": false, "error": { "kind": "no-plan", "message": "...", "details": { } } }
```

| Exit code | Meaning |
|---|---|
| 0 | `ok` is true |
| 1 | the request was right and the answer is "no": no plan, no ring, a file that is no construct, a failed check, a function that threw |
| 2 | the request is wrong: unknown operation, a field outside the form, a missing field, a wrong type, a file that is not there, unreadable JSON |
| 3 | the harness stopped on an exception of its own (`error.kind` is `crash`) |

A stack trace never reaches the output unless `SEQEDITOR_HEADLESS_DEBUG` is set. `--text` prints the answer as a short indented outline for a person; `--compact` prints the JSON on one line. A request is a JSON file, or `-` for standard input; operations without fields need no request.

**Versioning.** `apiVersion` is the version of the request and result forms of all operations. It rises whenever the request form or the result form of an existing operation changes in any way (a field removed, renamed, retyped, newly required or added). A new operation does not raise it. The forms are written in the code (`request` and `response` of each operation), shown by `info`, checked at run time (a request outside its form is refused with the field named; a result outside its form is a crash, never a silent drift) and pinned in `src/fixtures/headless/headless-contract-snapshot.json`. `call` and `exports` are not stable and are not pinned: their answers carry `"stable": false`.

**Conventions.** Positions are 1-based and inclusive; a range of a ring with `end` below `start` crosses the origin. A relative path is read from the folder the command was started in (`call` and `exports` take paths relative to the repository root). A file opens as the app opens it: a ring, whatever its LOCUS line or header says (a `.sbd` keeps the topology it states); `"circular": false` in a construct request says it is a line. The harness reads only the files a request names; it writes only the file a request names with `outFile` (`gel`).

## A construct in a request

Wherever an operation takes a construct, give exactly one of:

```json
{ "file": "plasmid.gb" }
{ "text": "LOCUS ...", "fileName": "plasmid.gb" }
{ "sequence": "ATGGC...", "name": "insert", "circular": false, "features": [ { "name": "orf", "type": "CDS", "start": 1, "end": 30, "strand": 1 } ], "primers": [ ] }
```

`file` and `text` are read by the app's own reader (GenBank, FASTA, SnapGene `.dna`, SeqBuilder `.sbd`, and the other formats the app opens). `circular` is optional in all three. Features and primers of a `sequence` are 1-based and inclusive; `qualifiers` and `locations` (the segments of a joined feature) are optional.

## Operations

Each operation is described in full by `info` (forms, example, notes). The examples below are the examples of `info`; they run from the root of the repository on the fixtures in `src/fixtures/headless/`.

| Operation | What it does | Function of the app |
|---|---|---|
| `info` | versions, runtime, every operation with its forms | |
| `selftest` | runs every operation on the fixtures and compares with Biopython's numbers | |
| `read` | a construct file as JSON: name, topology, length, features, primers, optionally the bases | `io/parseSequenceFile.ts` |
| `write-genbank` | a construct as GenBank text, as the app saves it | `io/exportSequence.ts` |
| `enzymes` | recognition site, cuts, overhang, Type IIS flag, kit tube number, Dam/Dcm sensitivity | `enzymes/enzymeData.ts`, `methylation.ts`, `labStockCatalog.ts` |
| `digest` | fragments, cut positions, non-cutters of constructs cut with named enzymes | `tools/digest/manualDigest.ts` |
| `compare-digests` | the digests that tell constructs apart on a gel | `tools/digest/comparator.ts` |
| `gel` | the predicted gel as a standalone HTML page | `tools/digest/VirtualGel.tsx` |
| `pcr` | binding sites of primers and every product | `tools/pcr/inSilicoPcr.ts` |
| `tm` | melting temperature of oligos | `seqview/primerTm.ts` |
| `gc-profile` | GC content, whole and in a sliding window | `tools/gc/gcProfile.ts` |
| `local-structure` | sliding-window MFE secondary-structure profile along a construct | `tools/structure/windowFold.ts`, `structureProfile.ts` |
| `rna-folding` | MFE structure, partition function, centroid, MEA, pair probabilities and mountain plots | `tools/rnafold/rnaFoldAnalysis.ts` |
| `plan-cloning` | Type IIS, Gibson or both: oligos, junctions, steps, simulation | `tools/cloning/planCloning.ts` |
| `plan-family` | family of related constructs planned together to share constant-part oligos | `tools/cloning/familyPlan.ts` |
| `align-reads` | reads aligned to a construct, every difference listed | `align/alignReads.ts`, `loadReads.ts` |
| `codon` | codon optimization with constraint repair | `tools/codon/pipeline.ts` |
| `silent-mutations` | smallest base changes that keep the protein: remove or introduce a site, move GC | `tools/silent/silentMutation.ts` |
| `random` | reproducible seeded random DNA sequence at exact GC avoiding chosen sites/motifs | `tools/random/randomSequence.ts` |
| `search-library` | features, bases or protein sequences in the construct files of folders | `search/librarySearch.ts` |
| `golden-gate` | ring and product of plasmids cut with a one-enzyme Type IIS system | `tools/goldengate/assemblyState.ts`, `assemble.ts` |
| `exports` | what a module of the repository exports (not stable) | |
| `call` | one exported function with JSON arguments (not stable) | any |

### read

```
node scripts/seqeditor-headless.mjs read request.json
{ "file": "src/fixtures/headless/synthetic-plasmid-a.gb", "withSequence": false }
```

Result: `source` (`kind`, `file`, `format`, `circularBy`: `open rule`, `file` or `request`), `construct` (`name`, `circular`, `length`, `description`, `accession`, `features`, `primers`, `sequence` with `withSequence`), `warnings`. A feature is `{ name, type, start, end, strand, locations?, qualifiers }`. `primers` holds the annotations the app keeps in its primer bucket (GenBank `primer_bind`); an annotation of type `PCR_primer` is in `features`. A file that is no construct is an error of kind `not-a-construct`.

### write-genbank

```
{ "construct": { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" } }
```

Result: `name`, `text`, `characters`, `keptSourceText`. A GenBank file is written back byte for byte (the app keeps the text of the source where nothing changed); bases with annotations are written as a new record. `name` sets the record name.

### enzymes

```
{ "names": ["EcoRI", "BsaI", "PaqCI"] }
```

Request: `names` (without it, the whole set), `scope` (`all`, the default, or `kit`), `typeIIS` (true keeps Type IIS enzymes). Result: `count`, `enzymes`, `unknown`. An enzyme is `{ name, site, topCut, bottomCut, overhang: { kind, length }, typeIIS, aliases, kit?, methylation? }`. The cuts are in bases from the first base of the recognition site, as the app stores them (EcoRI 1 and 5: a 4 nt 5' overhang). `kit` (the tube number of the FastDigest kit the app ships) and `methylation` (the manufacturer's Dam/Dcm statement) are present where the app has them. Scope `all` accepts any name or alias of the app's enzyme library and lists the 353 enzymes the app offers; scope `kit` is the kit alone, one enzyme per tube.

### digest

```
{ "constructs": [ { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" } ], "enzymes": ["EcoRI", "BamHI"] }
```

Result: `scope`, `unknownEnzymes` (names without a definition: nothing is said about any construct for them), `results` (per construct: `name`, `length`, `circular`, `fragments` ascending in bp, `cuts` with the 1-based position behind which each enzyme cuts, `nonCutters`, `invisible` fragments under 100 bp or over 10 kb, `comigrating` groups). n cuts of a ring leave n fragments, n cuts of a line n + 1; a ring that is not cut has no fragment. A name is accepted as a name or an alias, in any case.

### compare-digests

```
{ "constructs": [ { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" }, { "file": "src/fixtures/headless/synthetic-plasmid-c.gb" } ], "scope": "kit", "options": { "topN": 3 } }
```

Result: `constructs`, `discriminating` (single enzymes that tell the constructs apart), `combos` (best first: `enzymes`, `fragments` per construct, `diff`, `compromise`), `rejected`, `indistinguishable`, `relaxed`, `options` (the settings in force), and with `withMatrix` the result of every single enzyme. `options` are the settings of the Digest window: `minFrag`, `maxFrag`, `minFrags`, `maxFrags`, `minDiff`, `comboSize` ([low, high], at most 3 enzymes), `topN`, `preferShort`.

### gel

```
{ "lanes": [ { "label": "EcoRI", "fragments": [720, 2480] }, { "label": "EcoRI + BamHI", "fragments": [440, 720, 2040] } ], "title": "Predicted gel" }
```

or `constructs` with `enzymes` (one lane per construct). Result: `html` (a complete page; the picture is the SVG of the app's own component), `width`, `laneCount`, `laneLabels`, and `file` when `outFile` named a path to write. Needs the `typescript` package (see Installation).

### pcr

```
{ "template": { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" }, "annotatedPrimers": true }
```

Primers come from `primers` (`[{ name, sequence }]`), `primersText` or `primersFile` (FASTA, or one primer per line as name, tab, bases) and, with `annotatedPrimers`, from the annotations of the template. A primer binds where its 3' `k` bases (default 12, at least 10) match exactly, either strand, over the origin of a ring; its 5' part may differ and belongs to the product. `maxMismatches` (0 to 5) adds sites with mismatches in the 3' part, listed apart. Result: `sites` (`position3Prime` is the 1-based position of the primer's 3' base on the top strand; `strand` 1 for a forward primer, -1 for a reverse primer), `siteCountByPrimer`, `multiSitePrimers`, `amplicons` (`forwardPrimer`, `reversePrimer`, `length` in bp with the whole primers, `crossed`), `degeneratePrimers` and `shortPrimers` (named, not placed), and the lists for mismatches.

### tm

```
{ "sequences": [ { "name": "oligo-1", "sequence": "ACGTTGCAAGGCATTCGATCAGGC" } ] }
```

Nearest-neighbour Tm in degrees Celsius (SantaLucia 1998 parameters, salt correction; equal to Biopython's `Tm_NN` with `DNA_NN3`, `saltcorr=5` for a non-self-complementary duplex, checked in the contract gate). `sodium` (default 0.05) and `primer` (default 2.5e-7) are in mol/L. `tm` is null below 2 usable bases.

### gc-profile

```
{ "construct": { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" }, "window": 50, "columns": 20 }
```

Result: `overall` (fraction 0 to 1), `window`, `evaluated`, `lowest` and `highest` (`position` of the window centre, `gc`), `bands` (`position`, `min`, `mean`, `max` per column, at most `columns`, default 100). A ring is walked over its origin.

### local-structure

```
{ "construct": { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" }, "molecule": "rna", "window": 60, "columns": 20 }
```

Sliding-window MFE at 37 C (RNA Turner 2004 default, or DNA Mathews 2004, dangles `-d2`, isolated pairs allowed). `window` defaults to 60 nt (5 to 500 nt). Result: `evaluated`, `mean`, `lowest` and `highest` (`position` of the 1-based window centre, `mfe` in kcal/mol), `bands` (`position`, `min`, `mean`, `max` per column, at most `columns`, default 100), and optional `energies` when `withWindows` is true.

### rna-folding

```
{ "sequence": "GGGAGAUCGAGCCCAAAAGGGCUCGAUCUCCC", "molecule": "rna", "noLonelyPairs": false, "temperature": 37 }
```

Input is either `sequence` (RNA or DNA bases) or `construct` (optionally narrowed by `feature` or 1-based `range`, with optional `reversed`). Options: `molecule` (`rna`, default, or `dna`), `noLonelyPairs` (default `false`, matching the window), `temperature` (default 37 C, range -10 to 110 C), `meaGamma` (default 1), `minPairProbability` (default 1e-5), `withPairs` (include 1-based base-pair probabilities), `withPerBase` (include per-base unpaired probabilities, entropies and mountain plots), `ignoreLengthLimit` (default enforces 5 to 2000 nt). Result: `mfe`, `centroid`, `mea`, `ensemble` (`energy`, `mfeFrequency`, `diversity`), `entropyScale`, `pairCount`, `text` (`mfe`, `centroid` in RNAfold format), and optional `pairs` / `perBase`.

### plan-cloning

```
{ "chemistry": "gibson", "parts": [ { "name": "A", "map": "src/fixtures/headless/synthetic-source-1.gb", "feature": "part 1" }, { "name": "B", "map": "src/fixtures/headless/synthetic-source-2.gb", "feature": "part 2" }, { "name": "C", "map": "src/fixtures/headless/synthetic-source-3.gb", "feature": "part 3" } ] }
```

Request: `chemistry` (`typeIIS`, `gibson`, `hybrid`), `parts` in circle order, each `{ name, map | construct, feature | range, type?, reversed?, template?, madeBy? }` (`feature`: the exact name of one annotation; `range`: `[first, last]`, 1-based; `template`: `map`, the default, runs the PCRs on the whole source construct as the window does, or `self`), `stages` (`auto`, `single`, `two-step`, `one-pot`), `enzymes`, `overhangs` (`[{ after, sequence }]`), `junctionEnzymes` (`[{ after, enzyme }]`, one pot), `existingOligos` (a path) or `existingOligosText` (FASTA or tab-separated oligos in hand, used as primers where they anneal exactly once at a part end), `rules` (any rule of the planners by name; `rulesUsed` in the answer lists all), `withSequence`.

Result: `status` (`clean`: the simulation rebuilds the construct and finds no problem; `plan-with-problems`: a plan exists and `verification.problems` names what the simulation found; read `status` before relying on a plan), `targetLength`, `parts`, `junctions`, `primers` (`name`, `sequence`, `tail`, `annealing`, `direction`, `runsOn`, `stage`, `purpose`, `tm`, `existing`, `warning`, `annealingSitesOnConstruct`), `pcrs`, `stages`, `enzymes`, `made`, `verification`, `warnings`, `rulesUsed`, `notChecked` (what the simulation does not examine: hairpins and dimers, priming through a mismatch, binding outside the plan, methylation, ligation fidelity, whether a long amplicon amplifies). No plan is an error of kind `no-plan` with `details.details` (the planner's lines) and `details.fixes`. The planners choose the grouping of the parts themselves; a request field `groups` is not part of the form.

### plan-family

```
{ "chemistry": "gibson", "members": [ { "name": "variant-1", "parts": [ ... ] }, { "name": "variant-2", "parts": [ ... ] } ] }
```

Plans at least two related constructs together via `planFamily` so constant parts reuse the same oligos across members while changing parts carry the junction tails (Gibson overlaps or Type IIS overhang windows). Top-level `chemistry`, `stages`, `enzymes`, `existingOligos`, `existingOligosText` and `rules` act as defaults and may be overridden per member. Result: `counts` (`alone`, `family`, `saved`, `sharedByAll`), `oligos` (every distinct oligo across the family with 1-based `index`, `length`, `usedBy` member names, and `existing`), `members` (`name`, `together`, `ok`, plus `plan` in the `plan-cloning` shape or `error`), and `notes`. Returns error `no-plan` (exit 1) if no member can be planned.

### align-reads

```
{ "construct": { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" }, "reads": [ { "file": "src/fixtures/headless/synthetic-reads.fasta" } ] }
```

A read is a file (`.ab1` trace, FASTA, FASTQ, GenBank; a file with several records gives several reads) or `{ "sequence": "...", "name": "..." }`. A trace is trimmed by Mott's method (error limit 0.05) as the Align window does. Result per read: `strand` (`reverse`: the read is the reverse complement of the construct strand), `keptAfterQualityTrim`, `identity`, `mismatches`, `gapColumns`, `crossesOrigin`, `agreement`, and `variants`: every mismatch (at `position`), insertion (behind `position`) and deletion (`position` to `endPosition`) of the read, positions 1-based on the construct, with `phred` where the read has quality and `trace` (called peak and strongest other dye at the base) for a trace file. A deletion inside a run of one base is reported at the left end of the run (the left-aligned convention of the aligner). The harness measures and lists; it names nothing a mutation. `notReached` lists the stretches of the construct no read covers; `failedReads` names the reads that could not be read. Memory is about 3 bytes per base of read times base of construct.

### codon

```
{ "construct": { "file": "src/fixtures/headless/synthetic-plasmid-a.gb" }, "feature": "reporter CDS", "strategy": "max_cai" }
```

The coding sequence is `sequence` (bases in frame, or amino acids with `isProtein`) or a stretch of a `construct` named by `feature` (a feature on the minus strand is read as its reverse complement) or `range`. `context` (`chloroplast`, the default, or `plant_mitochondrion`) chooses the shipped usage table; `usageTable` (`{ translationTable, counts }`) gives another. `strategy`: `max_cai`, `frequency_matched`, `top_cai` (`topCai`: `wMin`, `topN`, `uniform`); the last two draw at random, `seed` fixes the draw and the answer says which seed was used. `avoid` lists enzyme names or motifs the result must not contain. Result: `optimizedDna`, `inputProtein`, `outputProtein`, `proteinUnchanged`, `caiBefore`, `caiAfter`, `gcBefore`, `gcAfter`, `codonsChanged`, `unresolved` (what the repair could not fix), `warnings`. At most 3000 bases, as in the Codon window (`ignoreSizeLimit` lifts it; the run time grows steeply).

### silent-mutations

```
{ "sequence": "ATGGGATCCAAAGGTTAA", "goal": "remove", "motif": "BamHI" }
```

`goal` `remove` (needs `motif`, an enzyme name or a motif of at least 4 specific bases; `alsoAvoid` lists motifs the edit must not create), `introduce` (`motif`, `limit`), or `gc` (`target`, a fraction). The coding sequence is given as for `codon`; its first base is the first base of a codon. Result: `proposals` (cheapest first: `changedBases`, `edits` with 1-based `position`, `codonChanges`, `siteStart`, `siteEnd`, `proteinUnchanged` checked by translating), `blockedSites`, and `gc` (`before`, `after`, `short`, `resultingSequence`) for goal `gc`.

### random

```
{ "length": 200, "gcPercent": 50, "seed": 42, "avoid": ["EcoRI", "BamHI", "BsaI"], "maxHomopolymer": 6 }
```

Generates a reproducible seeded random DNA sequence at exact `gcPercent` (0 to 100, default 50) and `length` (1 to 50000, default 500) using swap-only constraint repair so GC does not drift. `avoid` accepts enzyme names or IUPAC motifs (at least 4 specific bases, kept off both strands); `maxHomopolymer` defaults to 9 (0 disables); `minRepeat` defaults to 0. Result: `sequence`, `length`, `seed`, `gcPercent`, `swaps`, `gaveUp`, `unresolved` (independent final scan), `warnings`.

### search-library

```
{ "folders": ["src/fixtures/headless"], "query": { "mode": "feature", "text": "reporter CDS" } }
```

Reads every construct file of the folders at any depth (not `.txt`), then searches: `mode` `feature` (names, types and qualifiers; `A + B` asks for several features of one construct; `featureType`), `sequence` (bases, both strands, IUPAC codes, over the origin; at least 3), `protein` (six frames; at least 2). `minLength` and `maxLength` limit the constructs. Result: `filesRead`, `unreadable` (file and reason: never left out in silence), `truncated`, `hits` (`file`, `construct`, `start`, `end`, `forward`, `label`, `detail`), best answer first. `limit` defaults to 4000 hits.

### golden-gate

```
{ "enzyme": "BsaI", "parts": [ { "file": "src/fixtures/headless/golden-gate-kit/entry-1.gb" }, { "file": ".../entry-2.gb" }, { "file": ".../entry-3.gb" }, { "file": ".../destination.gb" } ] }
```

Cuts every plasmid at the sites of `enzyme` (a Type IIS enzyme that cuts outside its site and leaves a 5' overhang; a name or alias such as `PaqCI`), joins the fragments by their overhangs in either direction and returns the ring: `parts` (their fragments with overhangs), `ring` (`placements` in order with `flipped`, `sites` left in the product), `otherRings`, and `product` (`sequence`, `features` with the annotations of every part moved into the coordinates of the product, `genbank` with `withGenbank`). A feature across a cut is drawn to the edge and marked in its name; a primer across a cut is dropped. Plasmids that close no ring are an error of kind `no-ring` with the chains they form.

### exports and call

```
{ "module": "src/util/dna.ts" }
{ "module": "src/util/dna.ts", "export": "revComp", "args": ["GGATCC"] }
```

`exports` lists what a module exports (or, with `directory`, the modules of a directory); `call` runs one exported function with JSON arguments and returns the value as JSON (a map as a list of pairs, a set and a typed array as lists, a function as a marker string). These two are not stable: the functions, their parameters and results are those of the checkout, and the answer of `call` carries `"stable": false`. Paths are relative to the repository root and never leave it or enter `node_modules`. A function that needs a window cannot be called; a function that throws is an error of kind `call-failed`.

## What the harness cannot do

Everything that needs a window: choosing a folder or a file in a dialog, saving through the main process, the maps and every drawn view, the Electron IPC. A module that imports a `.tsx` file or a style sheet cannot be loaded (`gel` compiles the one component it needs with the TypeScript of the repository). Reading the oligo tables of the app from an Excel workbook is a function of the window; lists of oligos are given as FASTA or tab-separated text. The user's own enzymes, settings and remembered lists live in the browser's storage of the app; the harness starts with none (an in-memory, empty storage).

## Installation on a server

From a checkout of a release tag (or an unpacked `git archive` of it). Node 22.18 or later. Two recipes, both measured on a clean copy:

```
npm ci --ignore-scripts && npx patch-package                   # 618 packages, about 280 MB: every operation including gel
npm ci --omit=dev --ignore-scripts && npx patch-package        # 324 packages, about 110 MB: every operation except gel
```

`--ignore-scripts` keeps the install from downloading Electron, which a server does not need. `npx patch-package` applies the two patches to `@teselagen/bio-parsers` and `@teselagen/sequence-utils` that the app carries (`patches/`); it is needed for the answers to equal the app's (the GenBank writer), and `selftest` fails with the instruction when it was left out. `gel` needs the `typescript` package, which is a development dependency, so only the first recipe has it; without it `gel` answers with an error of kind `missing-dependency` and every other operation works. `npx patch-package` fetches the tool from the package registry when it is not installed (the second recipe); use a machine with network access for the install, not for the run.

Then:

```
node scripts/seqeditor-headless.mjs selftest      # after every update of the copy, every change of Node or of the packages
```

## Checking the contract

`selftest` runs every operation on its own example (the forms are checked as the call runs), compares the answers with numbers that Biopython derived from the same fixture files (`src/fixtures/headless/expected-by-biopython.json`, made by `dev/headless/headless-expected-from-biopython.py`) and holds the forms to the pin. It reads only the repository and writes nothing. Exit code 0: the contract holds. A check that cannot run because an optional part is missing is reported as `skipped` with the reason.

For the repository itself: `dev/headless/headless-contract-gate.mjs` calls the command line as a server does (exit codes, one JSON document, empty standard error, the forms of the pin) and has Biopython (`headless-contract-verify-independent.py`, no code of the app) work out the digests of random enzyme sets, the PCR sites and products, the intended constructs and primers of cloning plans and the ring of the Golden Gate kit from the original files. `dev/headless/headless-contract-gate-against-broken-copies.mjs` plants nine faults, one at a time, in copies of the repository and requires the gate to fail on each. A change of a form: raise `HEADLESS_API_VERSION` in `src/headless/headlessContract.ts` and run `node dev/headless/headless-contract-snapshot-write.mjs` in the same commit.

## Use as a library

```js
import { loadHeadless } from '<repository>/scripts/seqeditor-headless.mjs'
const { runOperation, operations } = await loadHeadless()
const answer = await runOperation('digest', { constructs: [{ file: 'a.gb' }], enzymes: ['EcoRI'] })   // { apiVersion, operation, ok, result | error }
```

`runOperation` never throws. `loadHeadless` registers the module hooks and the stand-ins for the browser once; call it before anything else of the repository is imported. Relative paths are read from the working folder of the process.

## Files

`scripts/seqeditor-headless.mjs` (entry), `scripts/seqeditor-headless-module-hooks.mjs`, `src/headless/` (`headlessContract.ts` versions, shapes and exit codes; `headlessRegistry.ts` the list of operations; one file per group of operations including `headlessRnaFoldOperation.ts` and `headlessCloningOperations.ts`; `headlessSelfTest.ts`; `headlessContractSnapshot.ts`), `src/fixtures/headless/` (synthetic constructs without lab data, the pin, the numbers of Biopython), `dev/headless/` (generator of the fixtures, the numbers of Biopython, the gate, the gate against broken copies, the pin writer).
