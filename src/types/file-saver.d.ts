// Ambient type shim for file-saver 2.0.5.
//
// file-saver ships no bundled .d.ts and there is no @types/file-saver installed,
// so under moduleResolution "bundler" TS cannot resolve a type for the module.
// We only use the named `saveAs(blob, filename)` export (see src/io/exportSequence.ts),
// so a minimal declaration is enough to keep `tsc -b` (npm run build) green.

declare module 'file-saver' {
  export function saveAs(
    data: Blob | string,
    filename?: string,
    options?: { autoBom?: boolean },
  ): void
  const fileSaver: { saveAs: typeof saveAs }
  export default fileSaver
}
