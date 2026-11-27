// Issue #156: no parser warning toasts while a whole library is read in the background.
//
// bio-parsers reports "Invalid character(s) detected and removed" / "Replaced X with Y" through its
// own `window.toastr.warning`, debounced by 200 ms, so the warnings of every file read within that
// window are joined into ONE toast, one line per file. Opening a single file, that toast is a
// useful statement about that file. Indexing a folder, it filled the screen of the first outside
// user. The library search already counts what it could not read ("N unreadable"), so nothing is
// dropped in silence; only the side channel is closed.
//
// The gate is read where the warning is COLLECTED (`showWarnings`, patched in
// patches/@teselagen+bio-parsers+0.4.38.patch), not where the toast fires: the toast fires 200 ms
// later, when the indexer may already have finished. A counter, not a flag, so two overlapping
// background reads cannot switch each other's gate off.

export const QUIET_PARSE_GLOBAL = '__seqEditorQuietParse'

type QuietWindow = { [QUIET_PARSE_GLOBAL]?: number }

function target(): QuietWindow | null {
  return typeof window !== 'undefined' ? (window as unknown as QuietWindow) : null
}

export async function withQuietParserWarnings<T>(run: () => Promise<T>): Promise<T> {
  const w = target()
  if (w) w[QUIET_PARSE_GLOBAL] = (w[QUIET_PARSE_GLOBAL] ?? 0) + 1
  try {
    return await run()
  } finally {
    if (w) w[QUIET_PARSE_GLOBAL] = Math.max(0, (w[QUIET_PARSE_GLOBAL] ?? 1) - 1)
  }
}
