SnapGene .dna files of public test collections, for the tests of the reader of .dna files (src/io/snapgeneDna.ts) and of the open path (src/io/snapgeneDnaOpenPath.test.ts). None is a sequence of a lab.

- `sample-d.dna`, `sample-f.dna`, `sample-hybridization-params.dna`, `linebreak_in_qualifier_text.dna`, `looped_feature_origin.dna`, `pFA-KanMX4.dna`: from `Tests/SnapGene/` of the Biopython repository (github.com/biopython/biopython), under the Biopython License Agreement / BSD 3-Clause License.
- `GFPuv_025_fwdfeature_revfeature_circular.dna`, `T7-promoter.dna` (there `T7 promoter.dna`), `addgene-plasmid-50004-sequence-74675.dna`, `test_sequence_1.dna`: from `packages/bio-parsers/test/testData/dna/` of the tg-oss repository (github.com/teselagen/tg-oss), MIT License.

`expected-by-the-packets-and-biopython.json` is what the app must hold of each file: made by `dev/dna-compat/dna-expected-from-the-packets-checked-by-biopython.py` from the packets of the file itself (an own parser, no code of the app) and checked against the SnapGene reader of Biopython (bases covered, strand and type of every feature and primer site agree).
