#!/usr/bin/env bash
# Publishes the exe built here as the GitHub release of the version in package.json.
#
# The one way a release is published from this machine. It publishes the versioned
# portable executable release/SeqEditor-<version>-portable.exe (so shared network folders and the
# SeqEditor.exe launcher automatically detect and keep versioned builds side by side).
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

echo "gh release create $TAG $COPY --title \"SeqEditor $VERSION\" --target $SHA --notes-file $NOTES --latest"
if [ "$DRY" = 1 ]; then echo "Dry run: nothing published."; exit 0; fi

gh release create "$TAG" "$COPY" --title "SeqEditor ${VERSION}" --target "$SHA" --notes-file "$NOTES" --latest
gh release view "$TAG" --json tagName,assets --jq '"Published \(.tagName): \([.assets[].name] | join(", "))"'

# The public variant follows every release (plan of 26.11.2026). A failure here does not undo the release above.
bash scripts/update-public-variant.sh "$SHA" || echo "The release is out, but the public variant was not updated (see above)." >&2

# Optional hook to sync a remote headless copy after a local release (kept outside the repo so no private host lives here).
if [ -n "${SEQEDITOR_HEADLESS_SYNC_CMD:-}" ]; then
  bash -c "$SEQEDITOR_HEADLESS_SYNC_CMD" || echo "The release is out, but the remote headless copy was not updated (see above)." >&2
fi
