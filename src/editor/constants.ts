// Editor config contracts — single source of truth for the OVE editor slice.
//
// EDITOR_NAME is the string keying OVE's redux slice. It MUST be identical to
// the `editorName` prop passed to <Editor> AND to the name passed to any later
// updateEditor(store, EDITOR_NAME, …) call, or OVE mounts empty (RESEARCH §Q2
// gotcha 4). Downstream plans (02-03 IO glue, 02-04 zoom spike) import this so
// the mount target and the imperative-update target can never drift apart.
export const EDITOR_NAME = 'main'
