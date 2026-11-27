// Split an absolute file path into its folder and its file name: the ONE rule for every place that hands a path to the native bridge
// as (folder, name), which is how the main process reads a file (electron/quickOpenFs.cjs readFileBytes).
//
// A file at the root of a drive keeps the root WITH its separator as its folder: 'F:\test.gb' -> ['F:\', 'test.gb']. Split into 'F:'
// (whole-app review, packet 3), the main process resolved the folder against the current directory OF THAT DRIVE (Node's
// path.resolve('F:', name) is drive-relative), so a double-clicked F:\test.gb or an oligo list stored at a drive root was read from
// the wrong place, or reported as not there.

/** [folder, name] of a path, for either separator. A bare name has the folder ''. */
export function splitPath(p: string): [string, string] {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  if (i < 0) return ['', p]
  const dir = p.slice(0, i)
  // the root keeps its separator: '' (POSIX '/x') and a bare drive ('F:') are not folders of their own
  return [dir === '' || /^[A-Za-z]:$/.test(dir) ? p.slice(0, i + 1) : dir, p.slice(i + 1)]
}
