SeqEditor: a desktop plasmid and sequence editor for the lab, built on the embedded Open Vector Editor (OVE), shipped as a portable Windows exe.

# SeqEditor

Opens GenBank, FASTA, FASTQ, SnapGene-exported and DNASTAR SeqBuilder `.sbd` files, and NCBI records by accession (typed into Quick-open). Shows each construct in three synchronised views: OVE's Sequence Map plus its own Circular and Linear maps. Several constructs are open at once, each in its own window. Saves GenBank losslessly (byte-identical where nothing changed), patches an opened `.sbd` in place and writes any construct as a new `.sbd`.

The current version is the latest release on the Releases page: one portable exe, `SeqEditor-portable.exe`, no installation.

## Modules

| Group | Module | What it does |
|---|---|---|
| Find | Search library | Searches all constructs in a folder for features, DNA sequences and protein motifs. |
| Find | Annotate primers | Searches an oligo table and finds all primers binding to the sequence. |
| Find | Enzymes cutting here | Lists the enzymes that cut within the selection, with their positions. |
| Find | BLAST | Submits the selected sequence to NCBI BLAST. |
| Digest | Digest | Suggests diagnostic digests for one or several plasmids and predicts the gel for any chosen set of enzymes. |
| Digest | PCR | Predicts every product of chosen primers on the template, finds primer pairs in the oligo tables for a selected region, and designs new primers for exactly that region. |
| Design | Custom cloning | Plans a Gibson or Type IIS assembly of freely chosen sequences and gives the oligos. |
| Design | Golden Gate assembly (work in progress) | Assembles plasmids with matching overhangs into the finished construct, with its map. |
| Design | Silent mutations | Proposes synonymous substitutions that remove or introduce a restriction site. |
| Design | Codon optimization | Recodes a coding sequence for a target organism, excluding chosen restriction sites. |
| Design | Random sequence | Generates random DNA of defined length and GC content, free of chosen restriction sites. |
| Design | Designer | Outlines a construct as a series of named blocks before any sequence exists. |
| Verify | Align sequencing reads | Aligns sequencing reads (.ab1, FASTA, FASTQ, GenBank) to the construct and shows each difference, with the chromatogram for .ab1. |
| View | Linear map (work in progress) | Makes a one-slide PowerPoint map of a construct or a selected region, every feature drawn to scale. |
| View | GC profile | Plots GC content along the construct, aligned with its features. |
| View | Local structure | Plots the folding free energy of a sliding window along the construct, aligned with its features. |
| View | Enzymes | Selects the restriction enzymes whose cut sites the maps show. |

The one source for these names and sentences inside the app is `src/workspace/moduleCatalog.ts`.

## Run from source

Requirements: Node 22 or newer, npm; Windows for the packaged exe.

```bash
npm ci               # also applies the patches to @teselagen packages (patch-package, postinstall)
npm run dev          # Vite dev server on http://localhost:5173
```

React, redux and react-redux are pinned exactly (React 18.3.1). Never install with `--force` or
`--legacy-peer-deps`: a second React instance breaks OVE. `npm run verify-single-react` checks it.

## Check

```bash
npm test             # vitest
npx tsc -b --noEmit  # the real typecheck; plain `tsc --noEmit` checks nothing here (solution-style tsconfig)
npm run build        # tsc -b && vite build
npm run lint
```

## Package the Windows exe

```bash
bash scripts/package-electron-manual.sh
```

Builds the frontend, assembles `release/SeqEditor/` and a portable exe `release/SeqEditor-portable.exe` (fixed name, so a shortcut survives updates; a versioned copy `release/SeqEditor-<version>-portable.exe` is kept beside it). The version comes from `package.json` alone. `release/` is gitignored: exes are distributed as GitHub release assets, never committed.

Without a Windows machine: `.github/workflows/windows-portable-release.yml` builds the exe on a GitHub-hosted Windows runner and publishes it as release `v<version>` once `.github/release-notes/v<version>.md` exists (push, or run the workflow by hand).

The Feedback button files GitHub issues. A token for it can be built in: as `SEQEDITOR_FEEDBACK_TOKEN` in a gitignored `.env.local`, or, for the workflow, as the repository secret of the same name. Without one, the app asks for a token or copies the report to the clipboard.

## Where things are

- `src/workspace/`: the multi-window app shell (windows, top bar, open and save)
- `src/map/`: the Circular and Linear maps; `src/editor/`, `src/ove/`: the OVE embedding
- `vendor/ove/`: the maintained fork of Open Vector Editor (`vendor/ove/FORK.md` lists every change)
- `src/tools/`: the modules (one folder each, registered in `src/tools/registry.ts`)
- `src/io/`: file formats (GenBank round trip, `.sbd` read and write, oligo tables, FASTQ)
- `src/align/`: read alignment
- `electron/`: main process and preload
- `patches/`: the patches applied to the other `@teselagen` packages (bio-parsers, sequence-utils)

## License

MIT (`LICENSE`), except the port of NAVIEW (`src/tools/rnafold/naviewLayout.ts`), which may be copied for non-commercial purposes only. Third-party components and their notices: `THIRD-PARTY-NOTICES.md`.
