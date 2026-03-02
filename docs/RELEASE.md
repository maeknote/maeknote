# Release Guide

> Local macOS build + publish assets to `maeknote/maeknote-release`

---

## 1. Overview

Releases are now managed in two places:

- **Code repository** (`maeknote/maeknote-app`): build and sign/notarize locally
- **Public release repository** (`maeknote/maeknote-release`): host GitHub Release assets for download and auto-update

The release source for `electron-updater` is configured in `electron-builder.yml`:

```yaml
publish:
  provider: github
  owner: maeknote
  repo: maeknote-release
```

---

## 2. Required Assets

Each release tag must include all of the following assets:

1. `MAEK.dmg`
2. `Maek Note-<version>-mac.zip` (or equivalent `*mac*.zip`)
3. `latest-mac.yml`

`*.blockmap` files are optional but uploaded when present.

---

## 3. Local Prerequisites

Before running release commands, ensure:

- macOS environment with signing certificate and notarization credentials
- `gh` CLI installed and authenticated (`gh auth login`)
- write permission to `maeknote/maeknote-release`
- dependencies installed (`npm ci`)

---

## 4. Secret Handling (Local Only)

Use local environment variables for signing + notarization credentials.

Recommended variable set (GitHub-secrets-style, text-based):

- `CSC_LINK` (base64-encoded `.p12` certificate)
- `CSC_KEY_PASSWORD` (`.p12` password)
- `APPLE_ID`
- `APPLE_APP_SPECIFIC_PASSWORD`
- `APPLE_TEAM_ID`

Important rules:

- Never commit these secrets to the repository.
- Do not store production secrets in tracked files.
- Keep secrets in your shell session, keychain tooling, or an untracked local file.
- See `.env.release.example` for variable names and local loading examples.

Recommended local secret file (outside this repository):

```bash
~/Documents/maeknote/release.env
```

Create `CSC_LINK` text from a `.p12` file:

```bash
base64 -i /path/to/developer-id.p12 | tr -d '\n' > ~/Documents/maeknote/csc_link.txt
```

Then put it into `~/Documents/maeknote/release.env`:

```bash
CSC_LINK="$(cat ~/Documents/maeknote/csc_link.txt)"
CSC_KEY_PASSWORD="your-p12-password"
APPLE_ID="your-apple-id-email"
APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
APPLE_TEAM_ID="XXXXXXXXXX"
```

Load it before running release commands:

```bash
set -a
source ~/Documents/maeknote/release.env
set +a
```

Example (current terminal session only):

```bash
export CSC_LINK="<base64-p12-text>"
export CSC_KEY_PASSWORD="<p12-password>"
export APPLE_ID="your-apple-id-email"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
export APPLE_TEAM_ID="XXXXXXXXXX"
```

Optional non-interactive auth for `gh`:

```bash
export GH_TOKEN="<token-with-release-repo-write-access>"
```

---

## 5. Release Commands

### Build local macOS release assets (no publish)

```bash
npm run release:build:mac
```

This runs:

- `npm run build`
- `electron-builder --mac --publish never`
- Uses `CSC_LINK`/`CSC_KEY_PASSWORD` and `APPLE_*` variables from your loaded secret env.

### Dry-run publish (no upload)

```bash
RELEASE_DRY_RUN=1 npm run release:publish
```

### Publish assets to `maeknote/maeknote-release`

```bash
npm run release:publish
```

The publish script:

1. Reads `package.json` version and uses `v<version>` as default release tag
2. Verifies required assets under `dist/`
3. Creates a draft release if the tag does not exist
4. Uploads assets with `--clobber`
5. Verifies required assets exist on the release

Script path:

- `scripts/release/publish-public-release.sh`

Supported environment variables:

- `RELEASE_REPO` (default: `maeknote/maeknote-release`)
- `RELEASE_DRY_RUN=1` to print commands without uploading
- `DIST_DIR` (default: `./dist`)

Release tag is always derived from `package.json` version as `v<version>`.

---

## 6. Standard Runbook (dev -> main -> release)

1. Finish release-related changes on `dev`
2. Update `package.json` version
3. Commit and push `dev`
4. Merge `dev` into `main`
5. Checkout `main` locally and pull latest
6. Load your local secret file (`CSC_*` + `APPLE_*`) in the current shell
7. Run `npm run release:build:mac`
8. Run `RELEASE_DRY_RUN=1 npm run release:publish`
9. Run `npm run release:publish`
10. Open the release in `maeknote/maeknote-release` and publish when validated
11. Verify in-app update detection

---

## 7. 배포 10단계 (한국어)

1. `package.json`의 `version`을 이번 배포 버전으로 올립니다.
2. 변경사항을 커밋하고 `dev`에 푸시합니다.
   ```bash
   git add electron-builder.yml package.json .github/workflows/release.yml docs/RELEASE.md scripts/release/publish-public-release.sh
   git commit -m "build: switch to local release and public release repo"
   git push origin dev
   ```
3. `dev`를 `main`에 반영합니다.
   ```bash
   git checkout main
   git pull origin main
   git merge --ff-only dev
   git push origin main
   ```
4. 로컬 배포 권한과 인증 상태를 확인합니다.
   ```bash
   set -a
   source ~/Documents/maeknote/release.env
   set +a
   gh auth status -h github.com
   ```
5. 로컬에서 릴리즈 빌드를 수행합니다.
   ```bash
   npm ci
   npm run release:build:mac
   ```
6. 산출물 3종이 생성됐는지 확인합니다.
   ```bash
   ls -lh dist/MAEK.dmg dist/*mac*.zip dist/latest-mac.yml
   ```
7. 업로드 드라이런을 실행합니다.
   ```bash
   RELEASE_DRY_RUN=1 npm run release:publish
   ```
8. 실제 업로드를 실행합니다.
   ```bash
   npm run release:publish
   ```
9. 출력된 릴리즈 URL에서 draft 내용을 검토하고 Publish합니다.
10. 배포 검증을 수행합니다.
   - `MAEK.dmg`, `*mac*.zip`, `latest-mac.yml` 3개 자산 존재 확인
   - 앱에서 업데이트 체크 시 신규 버전 감지 확인

---

## 8. Auto-Update Behavior

`electron-updater` checks GitHub releases from `maeknote/maeknote-release`.

Update flow:

1. App starts and calls `autoUpdater.checkForUpdates()`
2. Updater fetches release metadata (`latest-mac.yml`)
3. If newer version exists, update zip is downloaded
4. Update is installed on app quit (`autoInstallOnAppQuit=true`)

No renderer or IPC interface changes are required for this transition.

---

## 9. CI Workflow Scope

`.github/workflows/release.yml` is now **manual validation only**:

- trigger: `workflow_dispatch`
- runs: `npm ci`, `npm run typecheck`, `npx electron-vite build`
- does **not** publish release assets

This prevents duplicate publish paths and keeps release authority in local scripts.

---

## 10. Release Repository Guidance (`maeknote/maeknote-release`)

Recommended setup:

1. Keep repository public
2. Use `vX.Y.Z` tags only
3. Enforce required asset set (`MAEK.dmg`, `*mac*.zip`, `latest-mac.yml`)
4. Optionally add a `release.published` validation workflow to fail missing assets

---

## 11. Troubleshooting

| Problem | Cause | Fix |
|---------|-------|-----|
| `gh` command not found | GitHub CLI missing | Install GitHub CLI |
| `gh auth status` fails | Not logged in / wrong account | Run `gh auth login` with correct account |
| Publish fails with permission error | Token/account lacks repo write access | Grant write access to `maeknote/maeknote-release` |
| Script says required asset missing | Build incomplete or wrong output path | Re-run `npm run release:build:mac`, check `dist/` |
| App update not detected | Missing `latest-mac.yml` or wrong publish repo | Verify release assets and `electron-builder.yml` publish repo |
| Signing env vars missing | Local shell has no signing credentials | Load `CSC_LINK` and `CSC_KEY_PASSWORD` before build |
| Notarization env vars missing | Local shell has no Apple credentials | Load `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` before build |
| Secret leaked to repo | Credentials committed accidentally | Revoke/rotate secret immediately and rewrite git history if needed |
