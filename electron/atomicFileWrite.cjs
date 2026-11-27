// Replace a file without ever leaving it empty or half written.
//
// `fs.writeFile(path, data)` opens the target for truncation: the old content is gone the moment the file is opened, before the first new byte arrives. A write that then
// fails (volume full, a network share that drops, the program ending) leaves a construct file of 0 bytes or a fragment of the new text. So the new content goes to a temp
// file in the SAME folder (same volume, so the rename is one step for the file system), is flushed to disk, and a rename puts it in place. Any failure before the rename
// leaves the file as it was and removes the temp file.
//
// Used by every save of the main process (GenBank text, `.sbd` bytes, alignments, designs, oligo tables).
const fs = require('node:fs')
const path = require('node:path')

const isLockError = (err) => !!err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')

/**
 * The rename that puts the new file in place, tried again for a moment when Windows refuses it: a virus scanner, the search indexer or a sync client (Dropbox) opens a file that
 * just changed for a moment, and a rename over it fails with EPERM/EBUSY/EACCES until they let go (what graceful-fs does for every rename on Windows). A program that holds the
 * file for good (Excel opened it in the meantime) still fails, after about two seconds.
 */
async function renamePatiently(from, to, tries = 12) {
  for (let i = 0; ; i++) {
    try {
      return await fs.promises.rename(from, to)
    } catch (err) {
      if (!isLockError(err) || i >= tries - 1) throw err
      await new Promise((r) => setTimeout(r, Math.min(50 * (i + 1), 300)))
    }
  }
}

let serial = 0

/** Write `data` (a string with `encoding`, or bytes) to `full` through a temp file and a rename. Rejects with the original error; `full` is then unchanged. */
async function writeFileAtomic(full, data, encoding) {
  const tmp = path.join(path.dirname(full), `.${path.basename(full)}.${process.pid}.${++serial}.tmp`)
  try {
    const fh = await fs.promises.open(tmp, 'w')
    try {
      await fh.writeFile(data, encoding)
      await fh.sync()
    } finally {
      await fh.close()
    }
    await renamePatiently(tmp, full)
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {})
    throw err
  }
}

module.exports = { writeFileAtomic, renamePatiently, isLockError }
