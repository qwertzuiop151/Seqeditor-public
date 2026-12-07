#!/usr/bin/env bash
# Manual Electron portable packaging — assembles release/SeqEditor/ from the
# already-extracted node_modules/electron/dist, sidestepping electron-builder's
# temp-dir rename which trips Windows Defender EPERM on this machine.
# Produces a portable app FOLDER the user runs via SeqEditor.exe.
set -euo pipefail
cd "$(dirname "$0")/.."

# SEQ_PACKAGE_OUT builds the app folder somewhere else than release/SeqEditor: a copy that is RUNNING (the one the user is testing) holds that
# folder, and a second build, the release build beside the dev build, must not need it closed. The wrapped exe is release/SeqEditor-portable.exe
# whatever the folder is called, so copy it away before the next build overwrites it.
OUT="${SEQ_PACKAGE_OUT:-release/SeqEditor}"
# Single source of truth for the version: root package.json (drives the app
# version; the portable exe's NAME is fixed, issue #149). No hardcoded version below.
VERSION="$(node -p "require('./package.json').version")"
echo "Building SeqEditor v${VERSION}"

# Rebuild the frontend FIRST so the exe bundles the CURRENT code, not a stale dist.
# (Skipping this once shipped a v1.11.0 exe from a days-old dist — missing the codon
# fixes and still titled "vite-scaffold". Pass --skip-build only if dist is known fresh.)
if [ "${1:-}" != "--skip-build" ] && [ "${2:-}" != "--skip-build" ]; then
  echo "Rebuilding frontend (npm run build)..."
  npm run build
fi

# Only the app folder we are about to rebuild is cleared — NOT the whole release/ dir. Artifacts are
# version-stamped, so older ones cannot clash, and wiping the directory fails outright whenever a
# previously built portable .exe is still RUNNING (Windows refuses to delete or even rename a running
# image). That is what blocked the rebuild on 2026-07-25 twice: the author was testing the last exe.
rm -rf "$OUT"
mkdir -p "$OUT"

echo "Copying Electron runtime..."
cp -r node_modules/electron/dist/* "$OUT/"

echo "Installing app into resources/app..."
rm -f "$OUT/resources/default_app.asar"
APP="$OUT/resources/app"
mkdir -p "$APP/electron"
# Copy ALL electron cjs (main + preload + native-fs helper, FB-27) — not just main.cjs,
# or the preload bridge would be missing and native Quick-open would silently fall back.
cp electron/*.cjs "$APP/electron/"
# #61: the window/taskbar icon must travel WITH the app (main.cjs looks for it next to itself).
cp build/icon.ico "$APP/electron/icon.ico"
# #136: the `.sbd` SEED (pUC19 carrying a SeqBuilder file's view state) that "Save as .sbd" patches into whatever construct
# is being saved. Without it the app can still OPEN .sbd files and still save one back to the file it
# came from, but it cannot make a NEW one, so the copy is not optional.
cp electron/sbd-seed.sbd "$APP/electron/sbd-seed.sbd"
cp -r dist "$APP/dist"

# The licence notices travel WITH the app: third-party terms ask for their notice in every copy, and the bundle keeps no comment of any source file.
# SeqEditor's own LICENSE gets another name because the Electron runtime brings a LICENSE of its own into the same folder.
cp THIRD-PARTY-NOTICES.md "$OUT/THIRD-PARTY-NOTICES.md"
cp LICENSE "$OUT/LICENSE-SeqEditor.txt"

cat > "$APP/package.json" <<JSON
{
  "name": "seqeditor",
  "productName": "SeqEditor",
  "version": "${VERSION}",
  "main": "electron/main.cjs"
}
JSON

echo "Renaming launcher -> SeqEditor.exe..."
mv "$OUT/electron.exe" "$OUT/SeqEditor.exe"

echo "Portable app folder at: $OUT"
du -sh "$OUT" 2>/dev/null || true

# THE UNPACK FOLDER (issue #139, 09.09.2026). package.json cannot carry a comment, so the reason
# lives here: `portable.unpackDirName: true` is REQUIRED, and `true` really is the value that gives
# a PER-LAUNCH folder. electron-builder 26.15.3 does
#   if (typeof unpackDirName === "string" || !unpackDirName) UNPACK_DIR_NAME = unpackDirName || ksuid()
# so leaving it out (and `false`, which its docs recommend) bakes ONE %TEMP% folder name into the
# exe for every launch. portable.nsi then does `RMDir /r $INSTDIR` before extracting AND again after
# the app exits — so starting the exe a second time (a double-clicked .gb does exactly that) wipes
# the folder the RUNNING instance was extracted into. It survives on what it has already loaded and
# loses every lazily-fetched chunk: "Failed to fetch dynamically imported module".
# Wrap the folder into a SINGLE-FILE portable .exe. electron-builder's normal
# pack step re-extracts the 225MB Electron binary and trips Windows Defender
# (EPERM renaming win-unpacked.tmp); --prepackaged skips that and just wraps the
# folder we already assembled. Pass --folder-only to stop after the folder.
if [ "${1:-}" != "--folder-only" ]; then
  echo "Building single-file portable .exe (electron-builder --prepackaged)..."
  npx electron-builder --win portable --prepackaged "$OUT"
  # Issue #149: the portable exe has ONE fixed name, so a desktop shortcut keeps working across
  # updates; the version lives in the exe's metadata and in the app (Help, Feedback), both taken
  # from package.json. A versioned COPY stays in release/ for side-by-side runs (--compare) and so
  # that a running SeqEditor-portable.exe never blocks the next build from being kept.
  cp "release/SeqEditor-portable.exe" "release/SeqEditor-${VERSION}-portable.exe"
  echo "Single-file portable at: release/SeqEditor-portable.exe (copy: release/SeqEditor-${VERSION}-portable.exe)"
fi
echo "Done."
