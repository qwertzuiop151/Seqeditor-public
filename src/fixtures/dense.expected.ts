// Typed ground-truth for src/fixtures/dense.gb — the annotation-dense M0 fixture.
//
// These are the exact values `genbankToJson` (from `@teselagen/bio-parsers`,
// the installed 0.4.38) produces when parsing dense.gb, empirically captured
// at fixture-authoring time (2026-07-06). Coordinates are OVE's 0-based
// inclusive convention (GenBank source is 1-based; the parser converts).
//
// This file is the ground-truth both:
//  1. `fixture.shape.test.ts` asserts the fixture is genuinely dense (VALID-02).
//  2. Plan 02's round-trip diff asserts against, post-export-reimport (VALID-03).
//
// It also doubles as living documentation of what M0 measured — in particular
// the two color-qualifier probe (manifest item #4): `/color="#FF0000"` DID get
// remapped to `feat.color` on this installed version, while the ApE-style
// `/ApEinfo_fwdcolor="#00FF00"` did NOT — it survives only inside
// `feat.notes.ApEinfo_fwdcolor`. Both are asserted below.

export interface ExpectedFeature {
  /** Display name bio-parsers assigns (falls back to the first note, else "Untitled Feature"). */
  name: string
  type: string
  /** 0-based inclusive start (OVE/bio-parsers convention). */
  start: number
  /** 0-based inclusive end. When `end < start` the feature spans the circular origin. */
  end: number
  forward: boolean
  strand: 1 | -1
  /** Only set when the qualifier was remapped to `feat.color` directly (see note above). */
  color?: string
  /** Every qualifier key/value bio-parsers preserved, in insertion order. */
  notes: Record<string, string[]>
  /** Which bucket of `parsedSequence` this feature lands in. */
  category: 'features' | 'primers'
  /** True for the one deliberately origin-spanning feature (manifest item #6). */
  originSpanning?: boolean
}

export interface ExpectedFixture {
  name: string
  /** Exact sequence, case-normalized to lowercase (bio-parsers' normalization). */
  sequence: string
  length: number
  circular: true
  features: ExpectedFeature[]
  primers: ExpectedFeature[]
}

export const denseExpected: ExpectedFixture = {
  name: 'dense_fixture',
  // eslint-disable-next-line max-len
  sequence:
    'gttgtacgctatcgaattacctcgacgctgtcggctccttgtggtgctgcctagaagaccttgattcgctggaccccggactcggcaatacttacattgcaacattggttcaaaaatgtgtggtcgaagcctgtgcgaggccaagctgcggggaaaacccaactatacctgggcatgccccgctgcgacaacatgtaacgatcatttaaccaaagtatcatttcgtgccaaaccgagcctagccgtagtcttgaattagagctaactagcgcttctaccatcctaccgcgccccaacccctaaaagccatataggcttgtctctggaacaaagaagtggtagttgacgtgtgataggttaggctcattcctagtttagctcttggggacatgttgcgcttgacgtgcgttcaaacttttgagtactgaaatgaatcgtatctagttacagctgcaccatagtggcacctatgtttcggagacaaatagtaactctccgaagcctactagcgggatgtaggcccctataagccctcaagacgtcaccgcaacatagatttttagggcagtacctgttgcgggggagccctaagcgaggtgtatgtagcgtcgacgcggcactaatttcggtaaggacaagagtggaccaactctcaaacatggttcggctggctccactcgggtggctgcggatcacaggatattcccttagctttctaagacgacgctggcacaccgtaagatgaaatgcgaaacccctcaccgctatgaccgcaccatcgtgcatacagtgttcggatgagttgggtctatgccgtgccgggcgtttgtggcgtccaacgaatatgttcgcgcactgccacacaccggtatacataggacatcaattatcaccgcggtcaacacatgcgcaacttagtggcaactaaacgaaccaggtcctggactattgttgcagtcgcccccggaagactaacagtcagttctacatcaacctgatggtcgaagccgcccgcgcagaccggagtcgccacagagtagataggcctatgtggggactgcgggatttatgcgacgaccagctcgttcccactgatagactagcccctgtacaatcgtgcagggagacatacggctagatgcggcaagtccgtctctttacctcattgcgaacggatatatctcgcttgttctcaccagtttttctaattccgtatctgtccatcctaagctaagatcgctgatacgctgcactcccatgggcgtctgaaaggttaacaaccatagatgtgtaggttgtcttacgtctatcataagggctcacgtggagagcagctaccacatctcattggtgattcggacagtattgtgtcttgacacgaaatgtgtagtctaatttatgcatatacttgatttgtttgcgtacctagtgcagttcggactttgagacggccttgatcatgcataggactatttttttatgttgatcttgatttgcgagccccgagatggtgagcttatgtagtaatgtcatagttcgacgagaacacattttaacatggtgggaaaccactctgcggctatctctactgcggcatgctattgtatgttgacgcgcatttcatactgtgcctagtaatgaagaattaatttcccttccctctaagtatattggtattgccctgcacccaaatgttcaactagccatggccactcgcggatctccccacaccgccctttcgtgagccaaccggcccagcgcgtcggcgaggtgaggtagcactgtagacgcggtattctgtcgagaagctcaatcccacgttgcgaggttaaattcccgctaaactgcgaggcttggtggcgcccggcagaccctcacttcacatgggtacttgagaacaaggcggcttaaccggtaatgccacggacactctccgtgtactgatgctgcataaggcggttgtcttaggatttcctccgttacaactgttactgttggtt',
  length: 2000,
  circular: true,
  features: [
    {
      name: 'Encodes reporter protein',
      type: 'CDS',
      start: 99,
      end: 599,
      forward: true,
      strand: 1,
      color: '#FF0000',
      notes: { note: ['Encodes reporter protein'] },
      category: 'features',
    },
    {
      name: 'Constitutive promoter upstream of insert',
      type: 'promoter',
      start: 699,
      end: 749,
      forward: false,
      strand: -1,
      notes: { note: ['Constitutive promoter upstream of insert'] },
      category: 'features',
    },
    {
      name: 'Untitled Feature',
      type: 'terminator',
      start: 799,
      end: 849,
      forward: true,
      strand: 1,
      // No `color` here deliberately — probes whether /ApEinfo_fwdcolor gets
      // remapped like /color does. On the installed version it does NOT;
      // it survives only as notes.ApEinfo_fwdcolor (asserted below).
      notes: { ApEinfo_fwdcolor: ['#00FF00'] },
      category: 'features',
    },
    {
      name: 'First note on this feature',
      type: 'misc_feature',
      start: 899,
      end: 949,
      forward: false,
      strand: -1,
      notes: {
        note: ['First note on this feature', 'Second note on this feature'],
      },
      category: 'features',
    },
    {
      name: 'Origin-spanning marker feature',
      type: 'misc_feature',
      start: 1979,
      end: 49,
      forward: true,
      strand: 1,
      notes: { note: ['Origin-spanning marker feature'] },
      category: 'features',
      originSpanning: true,
    },
  ],
  primers: [
    {
      name: 'Forward sequencing primer',
      type: 'primer_bind',
      start: 49,
      end: 69,
      forward: true,
      strand: 1,
      notes: { note: ['Forward sequencing primer'] },
      category: 'primers',
    },
    {
      name: 'Reverse sequencing primer',
      type: 'primer_bind',
      start: 1199,
      end: 1219,
      forward: false,
      strand: -1,
      notes: { note: ['Reverse sequencing primer'] },
      category: 'primers',
    },
  ],
}
