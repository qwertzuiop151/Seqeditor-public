// "Open in source construct" (03.12.2026, his wish: "ich will mir das erste Amplikon nochmal im urspruenglichen Plasmid angucken ... warum nicht sie direkt speichern? Nicht den Pfad, woertlich den Plasmid, damit man ihn
// immer wieder herstellen kann, selbst wenn der urspruengliche weg ist"): what a part tells about the construct it was taken from, as the file that window opens and the stretch it lands on. Pure.
// The record itself travels with the part (`PartTemplate.genbank`, written by `partOfSequenceData` when the part is taken, kept in the stored list and in a saved Custom cloning window), so the source can be
// shown where the original file is gone. A part with no such text (a list stored before this version) shows the source as a plain record of its bases, which the template always holds.
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import { mod } from '../../util/circular'
import type { AssemblyPart } from './assemblyParts'
import { sourceKey } from './assemblyParts'

export interface SourceToOpen {
  /** The name of the window: the source's own name, as GenBank. */
  filename: string
  /** The record (GenBank text) in the orientation the source had when the part was taken. */
  text: string
  /** The stretch the part was taken from, in that orientation (0-based, inclusive; across the origin of a circular source `start` is larger than `end`). */
  select: { start: number; end: number }
  /** One window per source: the same text opens once, and a second part of the same source lands in the window that is open (the project rules issue #99). */
  identity: string
  /** Whether the record is the whole one the part was taken from (with its annotations) or only its bases. */
  complete: boolean
}

/** The name a source window gets: the name the source had, without the extension of its file, as a GenBank file. */
export function sourceFilename(name: string | undefined, fallback: string): string {
  const base = (name ?? '').trim() || fallback
  const stem = base.replace(/\.(sbd|gbk?|genbank|dna|fa|fasta|fas)$/i, '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'source'
  return `${stem}.gb`
}

/** The source a part is shown in, or null where the part was not taken from a construct (a design block, an oligo duplex). */
export function sourceToOpen(part: Pick<AssemblyPart, 'sequence' | 'source' | 'reversed' | 'template'>): SourceToOpen | null {
  const t = part.template
  if (!t || !t.sequence) return null
  const len = part.sequence.length
  const n = t.sequence.length
  const filename = sourceFilename(t.name, part.source.split(':')[0])
  // A part that was turned round has the reverse strand of the source as its template (reversedPart), and its start counts on that strand; the stored record is the source as it was taken.
  const start = t.genbank && part.reversed ? (t.circular ? mod(n - t.start - len, n) : n - t.start - len) : t.start
  const text = t.genbank ?? genbankTextOfRebuilt({ name: filename.replace(/\.gb$/, ''), sequence: t.sequence, circular: t.circular, features: [], primers: [] })
  const end = t.circular ? mod(start + len - 1, n) : start + len - 1
  return { filename, text, select: { start, end }, identity: `cloning-source:${sourceKey(text, true)}`, complete: !!t.genbank }
}
