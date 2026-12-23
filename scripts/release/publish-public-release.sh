#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIST_DIR="${DIST_DIR:-$ROOT_DIR/dist}"
RELEASE_DRY_RUN="${RELEASE_DRY_RUN:-0}"
RELEASE_DRAFT_ONLY="${RELEASE_DRAFT_ONLY:-0}"
RELEASE_ALLOW_PUBLISHED_OVERWRITE="${RELEASE_ALLOW_PUBLISHED_OVERWRITE:-0}"
export DIST_DIR
for flag in "$RELEASE_DRY_RUN" "$RELEASE_DRAFT_ONLY" "$RELEASE_ALLOW_PUBLISHED_OVERWRITE"; do
  if [[ "$flag" != "0" && "$flag" != "1" ]]; then
    echo "Error: release flags must be 0 or 1." >&2
    exit 1
  fi
done

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: gh CLI is required." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is required." >&2
  exit 1
fi

cd "$ROOT_DIR"
RELEASE_REPO="${RELEASE_REPO:-$(node -p "Object.values(require('./brand.json').updates).join('/')")}"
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

node "$ROOT_DIR/scripts/release/release-state.mjs" verify
node "$ROOT_DIR/scripts/release/refresh-latest-mac-dmg-metadata.mjs"
node "$ROOT_DIR/scripts/release/verify-release-metadata.mjs"

shopt -s nullglob
zip_files=("$DIST_DIR"/maeknote-*-mac.zip)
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

for blockmap in "$DIST_DIR"/*.blockmap; do
  [[ -f "$blockmap" ]] || continue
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
echo "Draft only:    $RELEASE_DRAFT_ONLY"
echo "Public overwrite: $RELEASE_ALLOW_PUBLISHED_OVERWRITE"
echo "Assets:"
printf '  - %s\n' "${assets[@]}"

# A failed API request must stop, rather than being mistaken for a missing tag.
# Paginate so old releases and authenticated drafts are included.
existing_draft="$(gh api "repos/$RELEASE_REPO/releases" --paginate \
  --jq ".[] | select(.tag_name == \"$RELEASE_TAG\") | .draft")"
if [[ "$existing_draft" == "false" && "$RELEASE_ALLOW_PUBLISHED_OVERWRITE" != "1" ]]; then
  echo "Error: $RELEASE_TAG is already published. Explicit overwrite authorization is required." >&2
  exit 1
fi
if [[ "$existing_draft" != "" && "$existing_draft" != "true" && "$existing_draft" != "false" ]]; then
  echo "Error: unexpected release state: $existing_draft" >&2
  exit 1
fi

notes_file="$(mktemp)"
trap 'rm -f "$notes_file"' EXIT
if [[ -n "$RELEASE_NOTES_FILE" ]]; then
  cat "$RELEASE_NOTES_FILE" > "$notes_file"
else
  printf 'Release %s\n' "$RELEASE_TAG" > "$notes_file"
fi
source_commit="$(git rev-parse HEAD)"
printf '\n<!-- maeknote-source: %s -->\n' "$source_commit" >> "$notes_file"

if [[ -n "$existing_draft" ]]; then
  echo "Reusing $RELEASE_TAG (draft=$existing_draft)."
  run_cmd gh release edit "$RELEASE_TAG" --repo "$RELEASE_REPO" --notes-file "$notes_file"
else
  run_cmd gh release create "$RELEASE_TAG" --repo "$RELEASE_REPO" \
    --title "$RELEASE_TAG" --draft --notes-file "$notes_file"
fi

run_cmd gh release upload "$RELEASE_TAG" "${assets[@]}" --repo "$RELEASE_REPO" --clobber

if [[ "$RELEASE_DRY_RUN" == "1" ]]; then
  if [[ "$RELEASE_DRAFT_ONLY" != "1" ]]; then
    run_cmd gh release edit "$RELEASE_TAG" --repo "$RELEASE_REPO" --draft=false
  fi
  echo "Dry run complete. Local metadata was refreshed; no remote changes were made."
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

if [[ "$RELEASE_DRAFT_ONLY" != "1" ]]; then
  gh release edit "$RELEASE_TAG" --repo "$RELEASE_REPO" --draft=false
fi
actual_draft="$(gh release view "$RELEASE_TAG" --repo "$RELEASE_REPO" --json isDraft --jq '.isDraft')"
expected_draft=false
if [[ "$RELEASE_DRAFT_ONLY" == "1" && "$existing_draft" != "false" ]]; then
  expected_draft=true
fi
if [[ "$actual_draft" != "$expected_draft" ]]; then
  echo "Error: release draft state is $actual_draft, expected $expected_draft." >&2
  exit 1
fi

release_url="$(gh release view "$RELEASE_TAG" --repo "$RELEASE_REPO" --json url --jq '.url')"
echo "Release assets verified (draft=$actual_draft)."
echo "Release URL: $release_url"
