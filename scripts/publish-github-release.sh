#!/usr/bin/env bash
# Publishes the exe built here as the GitHub release of the version in package.json.
#
# The one way a release is published from this machine. It exists because the asset
# NAME must not be typed by hand: the asset is always release/SeqEditor-portable.exe (fixed name,
# issue #149, so a shortcut and releases/latest/download/SeqEditor-portable.exe survive updates).
# v2.16.62 to v2.16.75 were published by hand with the versioned copy as the asset (issue #205).
#
# Usage: bash scripts/publish-github-release.sh [--dry-run]
# Stops with a sentence and exit code 1 when: the exe is missing or is not the build of this
# version, the release notes are missing, HEAD is not on origin/master, or the release exists.
set -euo pipefail
cd "$(dirname "$0")/.."

DRY=0
[ "${1:-}" = "--dry-run" ] && DRY=1

VERSION=$(node -p "require('./package.json').version")
TAG="v${VERSION}"
EXE="release/SeqEditor-portable.exe"
COPY="release/SeqEditor-${VERSION}-portable.exe"
NOTES=".github/release-notes/${TAG}.md"

stop() { echo "Not published. $1" >&2; exit 1; }

[ -f "$EXE" ] || stop "$EXE does not exist: run scripts/package-electron-manual.sh first."
[ -f "$COPY" ] || stop "$COPY does not exist, so $EXE is not known to be the build of $VERSION."
[ "$(sha256sum "$EXE" | cut -d' ' -f1)" = "$(sha256sum "$COPY" | cut -d' ' -f1)" ] \
  || stop "$EXE differs from $COPY: it is the build of another version."
[ -f "$NOTES" ] || stop "$NOTES does not exist."
[ -z "$(git status --porcelain -- "$NOTES")" ] || stop "$NOTES is not committed."

git fetch --quiet origin master
SHA=$(git rev-parse HEAD)
[ "$SHA" = "$(git rev-parse origin/master)" ] \
  || stop "HEAD ($SHA) is not origin/master: push first, the tag is set on the pushed commit."

if gh release view "$TAG" >/dev/null 2>&1; then
  stop "Release $TAG exists already (asset: $(gh release view "$TAG" --json assets --jq '[.assets[].name] | join(", ")'))."
fi

echo "gh release create $TAG $EXE --title \"SeqEditor $VERSION\" --target $SHA --notes-file $NOTES --latest"
if [ "$DRY" = 1 ]; then echo "Dry run: nothing published."; exit 0; fi

gh release create "$TAG" "$EXE" --title "SeqEditor ${VERSION}" --target "$SHA" --notes-file "$NOTES" --latest
gh release view "$TAG" --json tagName,assets --jq '"Published \(.tagName): \([.assets[].name] | join(", "))"'

# The public variant follows every release (plan of 26.11.2026). A failure here does not undo the release above.
bash scripts/update-public-variant.sh "$SHA" || echo "The release is out, but the public variant was not updated (see above)." >&2
