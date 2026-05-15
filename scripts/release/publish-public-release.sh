#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIST_DIR="${DIST_DIR:-$ROOT_DIR/dist}"
RELEASE_REPO="${RELEASE_REPO:-maeknote/maeknote-release}"
RELEASE_DRY_RUN="${RELEASE_DRY_RUN:-0}"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: gh CLI is required." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is required." >&2
  exit 1
fi

cd "$ROOT_DIR"
VERSION="$(node -p "require('./package.json').version")"
if [[ -n "${RELEASE_TAG:-}" ]]; then
  echo "Error: RELEASE_TAG override is disabled. Update package.json version instead." >&2
  exit 1
fi
RELEASE_TAG="v$VERSION"

# Release notes resolution (inline into the GitHub release).
# Precedence:
#   1. RELEASE_NOTES_FILE env var (explicit override)
#   2. docs/release-notes/v<version>.md (convention)
# If neither exists, fall back to a generic "Release v<version>" line.
RELEASE_NOTES_FILE="${RELEASE_NOTES_FILE:-$ROOT_DIR/docs/release-notes/$RELEASE_TAG.md}"
if [[ -f "$RELEASE_NOTES_FILE" ]]; then
  echo "Release notes: $RELEASE_NOTES_FILE"
else
  echo "Release notes: (not found at $RELEASE_NOTES_FILE — using fallback)"
  RELEASE_NOTES_FILE=""
fi

if [[ "$RELEASE_DRY_RUN" != "1" ]]; then
  if ! gh auth status -h github.com >/dev/null 2>&1; then
    echo "Error: gh auth is not configured for github.com." >&2
    exit 1
  fi
fi

if [[ ! -d "$DIST_DIR" ]]; then
  echo "Error: dist directory not found: $DIST_DIR" >&2
  exit 1
fi

if [[ ! -f "$DIST_DIR/maeknote.dmg" ]]; then
  echo "Error: required asset missing: $DIST_DIR/maeknote.dmg" >&2
  exit 1
fi

node "$ROOT_DIR/scripts/release/refresh-latest-mac-dmg-metadata.mjs"

shopt -s nullglob
zip_files=("$DIST_DIR"/maeknote-*-mac.zip)
blockmap_files=("$DIST_DIR"/*.blockmap)
shopt -u nullglob

if [[ "${#zip_files[@]}" -ne 1 ]]; then
  echo "Error: expected exactly one maeknote mac zip in $DIST_DIR, found ${#zip_files[@]}." >&2
  if [[ "${#zip_files[@]}" -gt 0 ]]; then
    printf 'Found:\n%s\n' "${zip_files[@]}" >&2
  fi
  exit 1
fi

if [[ ! -f "$DIST_DIR/latest-mac.yml" ]]; then
  echo "Error: required asset missing: $DIST_DIR/latest-mac.yml" >&2
  exit 1
fi

asset_dmg="$DIST_DIR/maeknote.dmg"
asset_zip="${zip_files[0]}"
asset_latest="$DIST_DIR/latest-mac.yml"
node "$ROOT_DIR/scripts/release/verify-mac-update-zip.mjs" "$asset_zip"
assets=("$asset_dmg" "$asset_zip" "$asset_latest")

for blockmap in "${blockmap_files[@]}"; do
  assets+=("$blockmap")
done

run_cmd() {
  if [[ "$RELEASE_DRY_RUN" == "1" ]]; then
    echo "[DRY RUN] $*"
  else
    "$@"
  fi
}

echo "Release repo: $RELEASE_REPO"
echo "Release tag:  $RELEASE_TAG"
echo "Dist dir:      $DIST_DIR"
echo "Assets:"
printf '  - %s\n' "${assets[@]}"

if gh release view "$RELEASE_TAG" --repo "$RELEASE_REPO" >/dev/null 2>&1; then
  echo "Release $RELEASE_TAG already exists in $RELEASE_REPO. Reusing it."
  # Refresh the existing release's notes so re-runs pick up any updates
  # to the notes file without requiring a manual edit in the GitHub UI.
  if [[ -n "$RELEASE_NOTES_FILE" ]]; then
    run_cmd gh release edit "$RELEASE_TAG" \
      --repo "$RELEASE_REPO" \
      --notes-file "$RELEASE_NOTES_FILE"
  fi
else
  if [[ -n "$RELEASE_NOTES_FILE" ]]; then
    run_cmd gh release create "$RELEASE_TAG" \
      --repo "$RELEASE_REPO" \
      --title "$RELEASE_TAG" \
      --draft \
      --notes-file "$RELEASE_NOTES_FILE"
  else
    run_cmd gh release create "$RELEASE_TAG" \
      --repo "$RELEASE_REPO" \
      --title "$RELEASE_TAG" \
      --draft \
      --notes "Release $RELEASE_TAG"
  fi
fi

run_cmd gh release upload "$RELEASE_TAG" "${assets[@]}" --repo "$RELEASE_REPO" --clobber

if [[ "$RELEASE_DRY_RUN" == "1" ]]; then
  echo "Dry run complete. No upload was performed."
  exit 0
fi

release_assets="$(gh release view "$RELEASE_TAG" --repo "$RELEASE_REPO" --json assets --jq '.assets[].name')"

required_assets=(
  "$(basename "$asset_dmg")"
  "$(basename "$asset_zip")"
  "$(basename "$asset_latest")"
)

for required in "${required_assets[@]}"; do
  if ! grep -Fxq "$required" <<<"$release_assets"; then
    echo "Error: required uploaded asset missing from release: $required" >&2
    echo "Release assets currently found:" >&2
    printf '%s\n' "$release_assets" >&2
    exit 1
  fi
done

release_url="$(gh release view "$RELEASE_TAG" --repo "$RELEASE_REPO" --json url --jq '.url')"
echo "Release upload verified."
echo "Release URL: $release_url"
