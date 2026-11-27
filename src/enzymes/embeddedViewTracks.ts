// Which annotation tracks an embedded preview shows when it takes over the switches of the window it reads from (whole-app review
// 22.11.2026, finding enzymes-dialogs-and-panels-01).
//
// A preview mirrors the source window's View switches so that it looks like that window and not like OVE's defaults. Mirroring ALL of
// them hid what the preview exists to show: with "Cut sites" off in the window, "Enzymes cutting here" drew no cut for any ticked enzyme
// while its list counted them, and with "Features" off the silent-mutations view lost its change marks (they are drawn as features).
// Pure; the component that dispatches the result is EmbeddedSequenceView.

/** OVE's key of the cut-site track. An embedded view draws only the enzymes it is given, so this track is never the source's to hide. */
const CUT_SITES = 'cutsites'

/**
 * The switches to apply to the preview, as [OVE track key, shown]: the source window's, except that the cut sites and every track in
 * `showTracks` are shown.
 */
export function mirroredTracks(source: Record<string, boolean> | undefined, showTracks: readonly string[] = []): [string, boolean][] {
  const always = new Set([CUT_SITES, ...showTracks])
  const out: [string, boolean][] = Object.entries(source ?? {}).map(([key, on]) => [key, always.has(key) || !!on])
  for (const key of always) if (!source || !(key in source)) out.push([key, true])
  return out
}

/** Whether the source window shows a track (OVE shows what is not switched off). */
export function sourceShowsTrack(source: Record<string, boolean> | undefined, key: string): boolean {
  return source?.[key] !== false
}
