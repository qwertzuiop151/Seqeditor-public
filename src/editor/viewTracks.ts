// The annotation tracks the display options can switch (label -> key of OVE's `annotationVisibility`),
// and how their state is read for display. Pure, so it is tested without the editor.
//
// Translations are intentionally not in the list: the translation section owns them, and two
// switches for one thing compete. PARTS are not in it either (2026-11-22): the app does not work with
// Parts, the editor core is told so (vendor/ove `initialSupportedTypes.parts = false`) and draws no
// Parts track, so a switch for it would switch nothing.
export const VIEW_TOGGLES: { label: string; key: string }[] = [
  { label: 'Features', key: 'features' },
  { label: 'Primers', key: 'primers' },
  { label: 'Cut sites', key: 'cutsites' },
  { label: 'ORFs', key: 'orfs' },
  { label: 'DNA colors', key: 'dnaColors' },
  { label: 'Axis', key: 'axis' },
  { label: 'Axis numbers', key: 'axisNumbers' },
]

/**
 * Which of the tracks are on, as ONE STRING ("1101011", in the order of VIEW_TOGGLES).
 *
 * A primitive on purpose. The list used to subscribe to the visibility OBJECT and compare the old
 * one with the new one key by key (react-redux `shallowEqual`). OVE changes the OLD object in place
 * before it hands out a new one (measured in the built app, 2026-11-19: after a switch, the object
 * read BEFORE the click already held the new value, and a new object was there as well), so old and
 * new always compared equal, the list was never drawn again, and a track that had been switched off
 * kept its tick. A string read out of the state at the moment of the comparison cannot be changed
 * behind the comparison's back.
 */
export function trackSignature(vis: Record<string, unknown> | undefined): string {
  return VIEW_TOGGLES.map(({ key }) => (vis?.[key] ? '1' : '0')).join('')
}
