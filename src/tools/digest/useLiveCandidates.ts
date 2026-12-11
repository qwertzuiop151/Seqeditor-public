// The open constructs a Digest window offers, with the sequence each window holds NOW (whole-app review packet 3, digest-12).
//
// The tool is started with a copy of every open construct's sequence (Workspace.runTool -> ctx.openSequences). The window used to digest
// that copy for as long as it was open, so an EcoRI site typed into the construct afterwards never reached the gel or the suggestions,
// while the header named the construct. Each candidate carries its window's editor name as `key`; the sequence is read from that
// editor's slice and followed. A window that has been closed keeps the copy it was started with.
import { useMemo } from 'react'
import { useOveSelector } from '../../ove/useOveSelector'
import type { RootState } from '../../ove/selectors'
import { useOpenConstructs } from '../../workspace/openConstructsStore'
import type { PlasmidInput } from './comparator'

const sameStrings = (a: readonly (string | undefined)[], b: readonly (string | undefined)[]) =>
  a.length === b.length && a.every((s, i) => s === b[i])

export function useLiveCandidates(candidates: PlasmidInput[]): PlasmidInput[] {
  const openConstructs = useOpenConstructs()
  const merged = useMemo(() => {
    if (openConstructs.length === 0) return candidates
    const seen = new Set(candidates.map((c) => c.key).filter(Boolean))
    const extras: PlasmidInput[] = []
    for (const oc of openConstructs) {
      if (!seen.has(oc.editorName)) {
        extras.push({ key: oc.editorName, title: oc.title, sequence: '', circular: true })
      }
    }
    return extras.length > 0 ? [...candidates, ...extras] : candidates
  }, [candidates, openConstructs])
  // An array of the strings the store holds: on a store update the comparison is by reference per window, so an unchanged sequence
  // costs nothing, and only an edit of a candidate renders the window again.
  const live = useOveSelector(
    (root: RootState) => merged.map((c) => (c.key ? (root.VectorEditor?.[c.key]?.sequenceData as { sequence?: string } | undefined)?.sequence : undefined)),
    sameStrings,
  )
  return useMemo(
    () => merged
      .map((c, i) => (live[i] && live[i] !== c.sequence ? { ...c, sequence: live[i] as string } : c))
      .filter((c) => c.sequence.length > 0),
    [merged, live],
  )
}

/** A plasmid of the applied set, with the sequence its open window holds now (by key; a folder-loaded plasmid has none and stays as it is). */
export function withLiveSequence(p: PlasmidInput, live: readonly PlasmidInput[]): PlasmidInput {
  if (!p.key) return p
  const now = live.find((c) => c.key === p.key)
  return now && now.sequence !== p.sequence ? { ...p, sequence: now.sequence } : p
}
