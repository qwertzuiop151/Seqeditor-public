// `align-reads`: sequencing reads (Sanger traces, FASTA and FASTQ reads, plasmid-length contigs) aligned against a construct with the aligner of the Align window, and every difference of
// every read from the construct listed. The reads are read and trimmed by the same code as the window (align/loadReads.ts), the alignment is `alignReads`; the list of differences is the
// harness's reading of the alignment columns (headlessReadVariants.ts).
import { BadRequestError, type HeadlessOperation } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, loadConstruct, type ConstructRef } from './headlessConstructModel'
import { fileObjectOf } from './headlessEnvironment'
import { variantsOfRead } from './headlessReadVariants'

interface ReadInput {
  file?: string
  sequence?: string
  name?: string
}

interface AlignReadsRequest {
  construct: ConstructRef
  reads: ReadInput[]
  maxVariants?: number
}

const VARIANT_SHAPE = {
  type: 'enum:mismatch,insertion,deletion',
  position: 'integer',
  endPosition: 'integer',
  referenceBases: 'string',
  readBases: 'string',
  'phred?': 'integer',
  'trace?': { calledBase: 'string', calledHeight: 'number', strongestOtherBase: 'string', strongestOtherHeight: 'number', otherToCalled: 'number' },
}

export const alignReadsOperation: HeadlessOperation = {
  name: 'align-reads',
  summary: 'Aligns sequencing reads against a construct and lists, per read, its strand, trimmed stretch, identity and every difference from the construct, and the stretches no read reaches.',
  stable: true,
  request: { construct: CONSTRUCT_REF_SHAPE, reads: [{ 'file?': 'string', 'sequence?': 'string', 'name?': 'string' }], 'maxVariants?': 'integer' },
  response: {
    construct: { name: 'string', length: 'integer', circular: 'boolean' },
    reads: [
      {
        name: 'string',
        strand: 'enum:forward,reverse',
        rawLength: 'integer',
        keptAfterQualityTrim: { from: 'integer', to: 'integer', length: 'integer', method: 'string' },
        identity: 'number',
        mismatches: 'integer',
        gapColumns: 'integer',
        crossesOrigin: 'boolean',
        agreement: { worstWindowPercent: 'number', longestMatchRun: 'integer', gapsPerKb: 'number', 'worstRegionOnConstruct?': { from: 'integer', to: 'integer' } },
        variantCount: 'integer',
        variants: [VARIANT_SHAPE],
        variantsTruncated: 'boolean',
      },
    ],
    notReached: [{ from: 'integer', to: 'integer', length: 'integer' }],
    failedReads: ['string'],
    elapsedMs: 'integer',
  },
  example: { construct: { file: 'src/fixtures/headless/synthetic-plasmid-a.gb' }, reads: [{ file: 'src/fixtures/headless/synthetic-reads.fasta' }] },
  notes: [
    'A read is a file ("file": .ab1 trace, FASTA, FASTQ, GenBank, plain sequence; a file with several records gives several reads) or bases ("sequence", with an optional "name"). A trace is trimmed by Mott\'s method (error limit 0.05) as the Align window does; "keptAfterQualityTrim" says what was kept, in the positions of the raw read.',
    '"strand": "reverse" means the read is the reverse complement of the construct strand. "identity" is the share of matching columns over the stretch the read covers (0 to 1). "gapColumns" counts gap characters on both rows.',
    'Each difference of a read from the construct is listed: a mismatch (at "position"), an insertion (the bases lie behind "position"; 0 = before the first base) or a deletion ("position" to "endPosition"). Positions are 1-based on the construct. "phred" is the quality of the read base where the read has one; "trace" gives the called peak and the strongest other dye at that peak (in the read\'s own strand) for a trace file. The harness measures and lists; it calls nothing a mutation.',
    '"agreement" says where the read agrees worst (the worst 50-column window, the longest run of matches); it labels and never drops a read.',
    '"notReached" lists the stretches of the construct that no read covers. "failedReads" names the reads that could not be read, with the reason; they are not aligned.',
    'The construct is a ring unless "circular": false is given in it; a read that crosses the origin is aligned across it. The aligner needs about 3 bytes of memory per base of read times base of construct.',
    '"maxVariants" (default 200) cuts the list per read; "variantCount" is the full count and "variantsTruncated" says so.',
  ],
  async run(req: AlignReadsRequest) {
    if (!req.reads.length) throw new BadRequestError('"reads" needs at least one read')
    const maxVariants = req.maxVariants ?? 200
    const ref = await loadConstruct(req.construct, 'construct')
    const { parseReadFiles, newReadId } = await import('../align/loadReads')
    const { alignReads } = await import('../align/alignReads')
    type Loaded = Awaited<ReturnType<typeof parseReadFiles>>['reads'][number]
    const reads: Loaded[] = []
    const failedReads: string[] = []
    for (const [i, r] of req.reads.entries()) {
      if ((r.file === undefined) === (r.sequence === undefined)) throw new BadRequestError(`reads[${i}]: give exactly one of "file" and "sequence"`)
      if (r.file !== undefined) {
        const parsed = await parseReadFiles([fileObjectOf(r.file)])
        reads.push(...parsed.reads)
        failedReads.push(...parsed.failed)
      } else {
        const sequence = (r.sequence as string).replace(/\s+/g, '').toUpperCase().replace(/U/g, 'T')
        if (!/^[ACGTN]+$/.test(sequence)) throw new BadRequestError(`reads[${i}].sequence holds a character that is no A, C, G, T or N`)
        reads.push({ id: newReadId(), name: r.name ?? `read ${i + 1}`, fileName: r.name ?? `read ${i + 1}`, sequence, quality: null, traceData: null, rawLength: sequence.length, trimStart: 0, trimEnd: sequence.length })
      }
    }
    if (!reads.length) {
      const { NoResultError } = await import('./headlessContract')
      throw new NoResultError('no-reads', `none of the reads could be read: ${failedReads.join('; ')}`, { failedReads })
    }
    const reference = ref.sequence.toUpperCase()
    const longest = Math.max(...reads.map((r) => r.sequence.length))
    if (3 * longest * reference.length > 2.5e9) throw new BadRequestError(`a ${longest} base read against a ${reference.length} bp construct needs about ${Math.round(((3 * longest * reference.length) / 1e9) * 10) / 10} GB; refused`)
    const t0 = Date.now()
    const res = alignReads(reference, reads.map((r) => ({ id: r.id, name: r.name, sequence: r.sequence })), { circularReference: ref.circular, minSupport: 0 })
    const elapsedMs = Date.now() - t0

    const cover = new Int32Array(reference.length + 2)
    const outReads = res.reads.map((a) => {
      const src = reads.find((r) => r.id === a.id) as Loaded
      const { variants, covered } = variantsOfRead(res.referenceAligned, a.alignedSeq, a.baseIndices, a.originSplitAfterBase, reference.length)
      for (let i = 1; i <= reference.length; i++) cover[i] += covered[i]
      const dye = (index: number | null) => {
        const td = src.traceData
        if (index === null || !td) return null
        const sample = td.peaks[index]
        if (sample === undefined) return null
        const heights: Record<string, number> = { A: td.A[sample], C: td.C[sample], G: td.G[sample], T: td.T[sample] }
        const called = src.sequence[index]
        const calledHeight = heights[called]
        if (calledHeight === undefined || !calledHeight) return null
        let other: string | null = null
        for (const d of ['A', 'C', 'G', 'T']) if (d !== called && (other === null || heights[d] > heights[other])) other = d
        if (other === null) return null
        return { calledBase: called, calledHeight, strongestOtherBase: other, strongestOtherHeight: heights[other], otherToCalled: Math.round((heights[other] / calledHeight) * 1000) / 1000 }
      }
      const listed = variants.slice(0, maxVariants).map((v) => {
        const phred = v.readIndex !== null && src.quality ? src.quality[v.readIndex] : undefined
        const trace = v.type === 'mismatch' ? dye(v.readIndex) : null
        return {
          type: v.type,
          position: v.position,
          endPosition: v.endPosition,
          referenceBases: v.referenceBases,
          readBases: v.readBases,
          ...(phred !== undefined ? { phred } : {}),
          ...(trace ? { trace } : {}),
        }
      })
      const ag = a.agreement
      return {
        name: a.name,
        strand: a.isReversed ? ('reverse' as const) : ('forward' as const),
        rawLength: src.rawLength,
        keptAfterQualityTrim: { from: src.trimStart + 1, to: src.trimEnd, length: src.sequence.length, method: src.quality ? 'Mott, error limit 0.05' : 'none (no quality in the read)' },
        identity: a.identity,
        mismatches: a.mismatches,
        gapColumns: a.gaps,
        crossesOrigin: a.originSplitAfterBase !== undefined,
        agreement: ag ? { worstWindowPercent: ag.worstWindow, longestMatchRun: ag.longestMatchRun, gapsPerKb: ag.gapsPerKb, ...(ag.worstRegionRef ? { worstRegionOnConstruct: ag.worstRegionRef } : {}) } : { worstWindowPercent: 0, longestMatchRun: 0, gapsPerKb: 0 },
        variantCount: variants.length,
        variants: listed,
        variantsTruncated: variants.length > maxVariants,
      }
    })
    const notReached: { from: number; to: number; length: number }[] = []
    for (let i = 1; i <= reference.length; i++) {
      if (cover[i] !== 0) continue
      const last = notReached[notReached.length - 1]
      if (last && last.to === i - 1) {
        last.to = i
        last.length++
      } else notReached.push({ from: i, to: i, length: 1 })
    }
    return { construct: { name: ref.name, length: reference.length, circular: ref.circular }, reads: outReads, notReached, failedReads, elapsedMs }
  },
}
