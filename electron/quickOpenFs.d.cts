// Type declarations for the CommonJS native-fs helper (FB-27), so TS-side imports
// (the unit test) are typed. Runtime impl in quickOpenFs.cjs.

/** Which safety cap stopped a folder walk. `null` on the type below means it ran to completion. */
export type ScanStopReason = 'time' | 'entries' | 'dirs' | 'depth'

/** Result of a folder walk. `truncated` true ⇒ files were missed; act on it, don't ignore it. */
export interface FolderScan {
  files: string[]
  truncated: boolean
  reason: ScanStopReason | null
  stats: { dirs: number; ms: number }
}

/** `onProgress` (UI prototype c): called at most every 250 ms with the count so far and the files found since the last call. */
export function listFolder(dir: string, exts?: readonly string[], onProgress?: (p: { found: number; dirs: number; files: string[] }) => void): Promise<FolderScan>
export function readFileBytes(dir: string, name: string): Promise<{ name: string; data: ArrayBuffer; path?: string }>
