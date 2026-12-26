# Release procedure

A normal release request completes versioning, the push to `main`, the signed
macOS build, notarization, upload, and public publication in one session. A
request for draft only stops after verified upload. Reviewing or editing the workflow
does not authorize a release.

Run each shell block with `/bin/bash` and `set -euo pipefail` (including when the
interactive shell is zsh). Stop on failure, poll long-running commands to
completion, and report the failing command without exposing credentials.

## 0. Preflight and recovery

Inspect `git status --short`, current branch, package/lockfile versions,
`git log -1`, existing dist artifacts and `dist/release-state.json`. Resolve
unrelated work before switching branches; do not auto-stash or sweep it into a
release commit. Fetch origin and use fast-forward-only pulls/merges.

Check GitHub authentication and the target version's release state before
versioning/building. A failed GitHub lookup is not proof that a release is
absent. Existing drafts can be resumed after source/artifact checks. Published
versions are protected by default; use a new version unless the user explicitly
requests replacement. Never force push.

Find the previous public release using `gh release view --repo
maeknote/maeknote-release --json tagName,body`. New releases include
`<!-- maeknote-source: <full source SHA> -->` in their body. Verify the SHA exists
in this source repository and is an ancestor of the candidate. Releases up to
2.0.14 name commits of an earlier, private repository. For these and for releases
without the marker, use the commit of the same version here
(`git log --grep "bump version to <version>"`). The public
repository's release tag/target does not identify the source commit. Record the
baseline version and verified SHA in `dist/release-checks.md` after cleaning.
If unresolved, record the comparison gap and use conservative review; do not
substitute an arbitrary last-N-commits range.

Recovery files live in ignored dist, never in release assets:

- `release-state.json`: version, source commit, ZIP filename and ZIP/DMG SHA-256.
- `notary-dmg.json`, `notary-zip.json`: Apple submission responses with IDs.
- `release-checks.md`: baseline mapping, notarization results and test evidence.

On resume run `node scripts/release/release-state.mjs verify` before reusing
submission IDs. Changed version/commit/ZIP/DMG means stop and investigate or
start a new build/submission. If interrupted between successful stapling and
state refresh, validate the DMG and use the `stapled` command in section 11.

## Version policy

Unless the user specifies a version, increment only the patch component of the
current intended release line (for example, 2.2.0 to 2.2.1). Features do not
implicitly authorize a minor or major bump. Use a minor/major version only when
explicitly requested. The current intended release line is 2.2.x. It began with
2.2.0, the first open-source release, because 2.1.0 was already published on
2026-11-19, before the releases 2.0.7 to 2.0.14.
A user-requested numbering correction may publish an unused lower version;
record the correction and explicitly mark the intended release as latest.
Never silently delete an already published release or enable updater downgrades.

## 1. Update the version

First require a clean worktree and update `main`:

```bash
set -euo pipefail
git checkout main
git pull --ff-only origin main
npm version <version> --no-git-tag-version --ignore-scripts
```

This updates `package.json` and both lockfile version fields without creating a
tag. The release tag is always `v<version>`; `RELEASE_TAG` overrides are rejected.
Choose an unused increasing version for a new release. Resume an existing draft
without repeating an already committed bump.

## 1a. Release notes

Create `docs/release-notes/v<version>.md` from the verified baseline's commits
and diffs. Write concise English user-facing notes, using **New Features**,
**Improvements**, and **Bug Fixes**, omitting empty categories. A release request
includes drafting these notes. Report insufficient history rather than inventing
changes. The script supports `RELEASE_NOTES_FILE` overrides and a generic
`Release v<version>` fallback, but the normal workflow always creates notes.

## 2. Commit and push

```bash
set -euo pipefail
git add package.json package-lock.json docs/release-notes/v<version>.md
git commit -m "chore(release): bump version to <version>"
git push origin main
```

If `main` accepts changes only through pull requests, push the commit to a branch
named `release/v<version>`, merge its pull request once CI passes, and pull `main`
again.

## 3. Check the commit to build

Wait until CI passes on `main`. Then build the exact pushed commit from a clean
worktree:

```bash
set -euo pipefail
git fetch origin
[[ -z "$(git status --porcelain)" ]]
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]]
```

## 4. Credentials

Source the local file inline in **every** invocation that needs signing/Apple
credentials; shell variables do not persist between tool invocations. Do not
print values or enable shell tracing. Missing credentials stop the release.

```bash
set -euo pipefail
set -a
source "$HOME/Documents/maeknote/release.env"
set +a
for key in CSC_LINK CSC_KEY_PASSWORD APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID; do
  if [[ -z "${!key:-}" ]]; then
    echo "Missing required variable: $key" >&2
    exit 1
  fi
done
gh auth status -h github.com
```

`RELEASE_REPO` defaults to the feed in `brand.json` (`maeknote/maeknote-release`). The Node version in `.nvmrc`, npm, gh,
Xcode command-line tools, and macOS signing access are required. Check environment
before expensive work, without sourcing or reading secrets during a review.

## 5. Clean only when starting a new build

```bash
set -euo pipefail
shopt -s nullglob
rm -f dist/maeknote.dmg dist/latest-mac.yml dist/maeknote-*-mac.zip dist/*.blockmap \
  dist/release-state.json dist/notary-dmg.json dist/notary-zip.json dist/release-checks.md
```

Do not run cleanup when resuming a submission. Save the resolved baseline in
`dist/release-checks.md` once dist exists. No matching glob is safe in Bash.

## 6. Signed release build

In the same Bash invocation as the credential block from section 4:

```bash
npm ci
npm run release:build:mac
```

The build runs typecheck. Also run `npm test` and the `npm run test:ui` scripts
for the changed features. This command packages with
`electron-builder.release.cjs`, which signs, notarizes the app during packaging
and writes the update feed; the container submissions below remain explicit
steps. The default `electron-builder.cjs` does none of that, so an app built
with `npm run build:mac` can never be released.

## 7. Artifacts and build record

```bash
set -euo pipefail
shopt -s nullglob
zips=(dist/maeknote-*-mac.zip)
[[ ${#zips[@]} -eq 1 ]]
version="$(node -p "require('./package.json').version")"
[[ "${zips[0]}" == "dist/maeknote-$version-mac.zip" ]]
ls -lh dist/maeknote.dmg "${zips[0]}" dist/latest-mac.yml
node scripts/release/release-state.mjs record
```

Record is refused for a dirty worktree or an existing record. Do not overwrite
state to hide mismatches. Keep the record until final verification completes.

## 8. Submit DMG and ZIP

In the same invocation as section 4's credential loading, first verify state:

```bash
node scripts/release/release-state.mjs verify
ZIP_PATH="dist/maeknote-$(node -p "require('./package.json').version")-mac.zip"
xcrun notarytool submit dist/maeknote.dmg --output-format json \
  --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID" > dist/notary-dmg.json
xcrun notarytool submit "$ZIP_PATH" --output-format json \
  --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID" > dist/notary-zip.json
```

If only one submission succeeded, reuse its recorded ID and submit only the
missing artifact after verifying hashes. Preserve successful responses; inspect
any failed/partial response before retrying. Never ask for IDs already on disk.

## 9. Continue in this session

Continue directly to waiting. Do not end the session merely because Apple is
processing submissions. If interrupted, recover from the files in section 0.

## 10. Wait for both submissions

With credentials loaded and state verified:

```bash
for response in dist/notary-dmg.json dist/notary-zip.json; do
  submission_id="$(node -e 'const r=require("./"+process.argv[1]); if(!r.id) process.exit(1); console.log(r.id)' "$response")"
  xcrun notarytool wait "$submission_id" \
    --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" \
    --team-id "$APPLE_TEAM_ID"
done
```

Both results must be `Accepted`. Record them in release-checks. For a timeout or
pending status, retain IDs and continue waiting. For Invalid/Rejected, stop and
fetch `xcrun notarytool log <failed-id>` with the same credential flags. Diagnose
the failed artifact; do not accidentally fetch only the DMG log for ZIP failure.

## 11. Staple and validate

```bash
set -euo pipefail
xcrun stapler staple dist/maeknote.dmg
xcrun stapler validate dist/maeknote.dmg
node scripts/release/release-state.mjs stapled
```

The last command revalidates the ticket and refreshes only the DMG hash, while
requiring the ZIP/source to remain unchanged. Never rezip the notarized ZIP.

## 12. Verify actual update payload and runtime

```bash
set -euo pipefail
ZIP_PATH="dist/maeknote-$(node -p "require('./package.json').version")-mac.zip"
node scripts/release/verify-mac-update-zip.mjs "$ZIP_PATH"
```

The verifier extracts into a temporary directory and checks bundle/package/ZIP
versions, the official update feed, main/preload/renderer/worker files, production dependency manifests,
unpacked SQLite native binary, guide resources, and forbidden workspace state
both inside and outside ASAR. It cleans its temporary directory on failure too.

Also launch the packaged app with a temporary `--user-data-dir` and a disposable
workspace. Verify database creation/query (native module loading), an external
file edit appearing through the watcher, and guide access. Do not substitute
development-mode tests for packaged runtime evidence. Record exact artifact,
profile/workspace, result, and reasons for unavailable checks. A failed test
stops publication; unavailable checks must be disclosed before continuing.

## 13. Update compatibility gate

Compare the verified public baseline to the build commit:

```bash
set -euo pipefail
git diff "$BASELINE_COMMIT" HEAD -- electron-builder.yml electron-builder.cjs \
  electron-builder.release.cjs brand.json electron.vite.config.ts \
  package.json package-lock.json src/main/updater.ts scripts/release build resources
```

Review `files`, `asarUnpack`, `extraResources`, signing/notarization,
Electron/builder/updater versions, native/helper binaries, generated state, and
update download/install changes. Record risks; prefer a bridge release when
packaging/updater changes can be separated.

Smoke-test from the previous public release and supported older installed
baselines, including 1.0.7 until explicitly retired. A draft is not the public
update feed: use an isolated candidate feed when available before publication;
otherwise record the missing prepublication coverage and perform feasible
checks after publication. Avoid replacing the user's installed app/workspace
merely to obtain test coverage.

For each baseline verify detection, download and restart installation, then:

- `/Applications/Maek Note.app/Contents/Info.plist` has the new version.
- `~/Library/Caches/com.maeknote.app.ShipIt/ShipIt_stdout.log` has a new successful install.
- `~/Library/Application Support/Maek Note/maeknote-app-config.json` has no new `updateState.lastError`.
- No new `Maek Note*.ips` crash report appears during the test window.

Only passed tests support a claim of automatic-update compatibility. Test
failure stops publication. If an old updater fails before new code runs,
recommend a bridge/manual DMG fallback. If testing is unavailable, record the
reason and residual risk before proceeding; do not claim compatibility.

## 14. Upload/publication dry run

```bash
set -euo pipefail
RELEASE_DRY_RUN=1 npm run release:publish
```

This refreshes **local** DMG hash/size metadata after stapling, writes
`minimumSystemVersion` into the feed so that Macs which cannot start the app do not
get the update, validates version,
file names, ZIP/DMG hashes and sizes, checks ZIP structure and saved artifact
state, and reads GitHub release state. It prints intended remote mutations but
does not perform them. Inspect repository, tag, mode and all assets, including
optional blockmaps. Authentication/API failures stop, including in dry run.

## 15. Upload and publish

```bash
set -euo pipefail
npm run release:publish
```

The script creates/reuses a draft, updates notes with a source-commit marker,
uploads assets, verifies required uploaded assets, then publishes with
`gh release edit --draft=false` and checks final state. An upload/verification
failure leaves the draft unpublished for recovery.

Modes (apply the same flags to dry run and real execution):

- `RELEASE_DRAFT_ONLY=1`: upload and verify, leave the draft unpublished.
- `RELEASE_ALLOW_PUBLISHED_OVERWRITE=1`: replace an already public release's
  assets/notes, **only with explicit user authorization**. Public asset
  replacement is not atomic and cannot be protected by a draft gate.
- `DIST_DIR`: alternate artifact directory; it must contain a matching state record.
- `RELEASE_REPO`, `RELEASE_NOTES_FILE`: explicit repository/notes overrides.

Never enable overwrite to make a retry pass without the user's instruction.

## 16. Final verification and report

Report version, source commit, release URL, draft/public status, both notary
results, stapling, payload/metadata checks and runtime/update test evidence.
For public releases verify feasible update detection/download/install behavior;
for draft-only do not describe the release as publicly available. State any
unexecuted tests and residual compatibility risks. If a post-publication check
fails, clearly report that the release is already public; do not silently
replace assets, delete the release or roll back.
