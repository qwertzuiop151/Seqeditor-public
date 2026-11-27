// The alignment as an aligned FASTA file. Its own module because the save route pulls in
// `file-saver`, and the pure helpers in alignment-utils.ts must stay importable without a browser.
import type { Alignment, AlignmentRow } from './types'
import { saveTextAs } from '../../io/saveTextAs'
import { formatIdentityPercent } from './alignment-utils'

/** The column after which the `afterBase`-th base of `row` stands, i.e. where a seam begins. */
function columnAfterBase(row: string, afterBase: number): number {
  let bases = 0
  for (let col = 0; col < row.length; col++) {
    if (row[col] === '-') continue
    if (++bases === afterBase) return col + 1
  }
  return row.length
}

function header(q: AlignmentRow, part?: string): string {
  const facts: string[] = []
  if (q.identity != null) facts.push(`${formatIdentityPercent(q.identity, (q.mismatches ?? 0) + (q.gaps ?? 0) > 0)}% identity`)
  if (q.mismatches != null) facts.push(`${q.mismatches} mismatch${q.mismatches === 1 ? '' : 'es'}`)
  if (q.gaps != null) facts.push(`${q.gaps} gap${q.gaps === 1 ? '' : 's'}`)
  return `>${q.name}${part ? ` ${part}` : ''}${facts.length ? ` [${facts.join(', ')}]` : ''}`
}

/**
 * The FASTA text. A read cut at the circular origin is written as TWO records, each holding one
 * piece on the full column axis: in one row the columns between its pieces would read as a deletion
 * of the whole unread middle to any program that opens the file (review 2026-11-03).
 */
export function alignmentFastaText(alignment: Alignment): string {
  const lines: string[] = [`>${alignment.ref.name}`, alignment.referenceAligned]
  for (const q of alignment.queries) {
    const split = q.originSplitAfterBase
    if (split && split > 0) {
      const cut = columnAfterBase(q.alignedSeq, split)
      const first = q.alignedSeq.slice(0, cut) + '-'.repeat(q.alignedSeq.length - cut)
      const second = '-'.repeat(cut) + q.alignedSeq.slice(cut)
      lines.push(header(q, '(part 1 of 2)'), first, header(q, '(part 2 of 2)'), second)
    } else {
      lines.push(header(q), q.alignedSeq)
    }
  }
  return lines.join('\n') + '\n'
}

// Through the app's ONE save route (native dialog first), named after the construct. It used to be a
// bare blob download called `alignment_alignmen.fasta` (newcomer audit 2026-10-10).
export function exportFasta(alignment: Alignment) {
  const base = alignment.ref.name.replace(/\.[^.]+$/, '')
  void saveTextAs(alignmentFastaText(alignment), {
    suggestedName: `${base}_alignment.fasta`,
    description: 'FASTA alignment',
    accept: { 'text/plain': ['.fasta', '.fa'] },
    ensureExt: (n) => (/\.(fasta|fa)$/i.test(n) ? n : `${n}.fasta`),
  })
}
