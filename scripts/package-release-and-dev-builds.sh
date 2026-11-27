#!/usr/bin/env bash
# NOT IN USE since 2026-10-29: no module is gated any more (one version, Custom cloning and Golden Gate marked "Work in progress"), so the bundle
# check below would fail on the module that is now in the release. Use scripts/package-electron-manual.sh for the one exe. Kept for the day a
# module has to be hidden again (src/devModules.ts).
#
# Builds BOTH exes of one version from ONE source tree: the RELEASE build (without the modules that are not released) and the DEV build
# (VITE_DEV_MODULES=1, its version reads "<version>-dev"), each into an app folder of its own so that a copy of release/SeqEditor that is
# running (the one under test) is not in the way. The two wrapped exes end up in release/publish-<version>/:
#   SeqEditor-portable.exe                  the release build (what `gh release create v<version>` publishes)
#   SeqEditor-<version>-dev-portable.exe    the dev build (published as a pre-release for testing)
# Then it checks what a project rule demands before every release: the RELEASE bundle carries no string of an unreleased module, and
# the DEV bundle does (a check that finds nothing in both would prove nothing). The source fingerprint before and after the builds must be
# the same, or the exes would not be the build of the commit they are published with.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
PUB="release/publish-${VERSION}"
mkdir -p "$PUB"
rm -f "$PUB"/*.exe

fingerprint() {
  find src electron scripts public patches index.html package.json package-lock.json vite.config.ts tsconfig*.json -type f 2>/dev/null | sort | xargs sha256sum | sha256sum | cut -c1-16
}
BEFORE="$(fingerprint)"
echo "Source fingerprint: ${BEFORE}"

echo "== DEV build (${VERSION}-dev) =="
SEQ_PACKAGE_OUT=release/build-dev VITE_DEV_MODULES=1 bash scripts/package-electron-manual.sh
cp release/SeqEditor-portable.exe "${PUB}/SeqEditor-${VERSION}-dev-portable.exe"

echo "== RELEASE build (${VERSION}) =="
SEQ_PACKAGE_OUT=release/build-release bash scripts/package-electron-manual.sh
cp release/SeqEditor-portable.exe "${PUB}/SeqEditor-portable.exe"

echo "== Bundle check =="
# the strings of the unreleased module (Custom cloning): menu item, window, plan sentences
UNRELEASED=("Add to assembly" "Custom cloning" "Simulated product equals" "carried in the primer of")
status=0
for s in "${UNRELEASED[@]}"; do
  rel="$(grep -l -F -- "$s" release/build-release/resources/app/dist/assets/*.js 2>/dev/null || true)"
  dev="$(grep -l -F -- "$s" release/build-dev/resources/app/dist/assets/*.js 2>/dev/null || true)"
  if [ -n "$rel" ]; then echo "FAIL: the RELEASE bundle contains \"$s\": $rel"; status=1; fi
  if [ -z "$dev" ]; then echo "FAIL: the DEV bundle does not contain \"$s\" (the check would prove nothing)"; status=1; fi
done
[ "$status" = 0 ] && echo "OK: no unreleased string in the release bundle, all of them in the dev bundle"

AFTER="$(fingerprint)"
if [ "$AFTER" != "$BEFORE" ]; then echo "FAIL: the source changed during the build (${BEFORE} -> ${AFTER})"; status=1; else echo "OK: source unchanged during the builds (${AFTER})"; fi

echo "== Result =="
( cd "$PUB" && sha256sum *.exe && ls -l *.exe )
echo "release app version: $(node -p "require('./release/build-release/resources/app/package.json').version")"
echo "ALL-BUILT status=${status}"
exit "$status"
