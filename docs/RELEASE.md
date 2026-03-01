# Release Guide

> How to build, publish, and auto-update Maek Note

---

## 1. Overview

Releases are triggered by pushing a **version tag** (e.g. `v0.1.0`) to the repository. A simple push to `main` does **not** trigger a release.

```
code changes → version bump → push to main → create tag → push tag → CI builds & publishes
```

### Build Artifacts (macOS)

| Format | Filename | Purpose |
|--------|----------|---------|
| DMG | `MAEK.dmg` | Disk image for distribution |
| ZIP | `Maek Note-{version}-mac.zip` | Archive (used by auto-updater) |

---

## 2. Release Procedure

### Step 1: Commit your changes

```bash
git add .
git commit -m "feat(chat): add session export"
```

### Step 2: Bump version in `package.json`

Update the `version` field following [SemVer](https://semver.org/):

```
MAJOR.MINOR.PATCH
```

- **PATCH** (0.0.1 → 0.0.2): Bug fixes, minor tweaks
- **MINOR** (0.0.2 → 0.1.0): New features, backward-compatible
- **MAJOR** (0.1.0 → 1.0.0): Breaking changes

### Step 3: Commit the version bump

```bash
git add package.json
git commit -m "chore: bump version to 0.0.2"
```

### Step 4: Push to main

```bash
git push origin main
```

### Step 5: Create and push a version tag

The tag **must** match the `v*` pattern and should match `package.json` version:

```bash
git tag v0.0.2
git push origin v0.0.2
```

This triggers the Release workflow in GitHub Actions.

---

## 3. Auto-Update Mechanism

### How it works

`electron-updater` uses the `publish` config in `electron-builder.yml` to determine where to check for updates:

```yaml
# electron-builder.yml
publish:
  provider: github
  owner: maeknote
  repo: maeknote-app
```

When a release is published, electron-builder uploads the artifacts **and** a `latest-mac.yml` metadata file to GitHub Releases. On app launch, `electron-updater` fetches this file to detect new versions.

### Update flow

1. App launches → `autoUpdater.checkForUpdates()` after 3s delay
2. Fetches `latest-mac.yml` from `https://github.com/maeknote/maeknote-app/releases`
3. Compares remote version with `package.json` version baked into the app
4. If newer → downloads in background → notifies renderer via IPC
5. On next app quit → installs the update automatically

### Key settings (`src/main/updater.ts`)

| Setting | Value | Effect |
|---------|-------|--------|
| `autoDownload` | `true` | Downloads update silently |
| `autoInstallOnAppQuit` | `true` | Installs on next quit |
| Dev mode | Skipped | No update checks in development |

### Forking

If you fork this project, update `owner` and `repo` in `electron-builder.yml` to point to your own GitHub repository.

---

## 4. CI Workflow

The release workflow (`.github/workflows/release.yml`) runs on `macos-latest` and:

1. Checks out code
2. Verifies notarization endpoint reachability before heavy build
3. Installs dependencies (`npm ci`)
4. Builds the app (`electron-vite build`)
5. Builds macOS distributables & publishes to GitHub Releases (concise logs by default)
6. Retries build only when notarization fails with network route errors (`-1009`)
7. Enables verbose debug logs only on retry attempts or when `RELEASE_DEBUG=1`

### Required GitHub Secrets

| Secret | Purpose |
|--------|---------|
| `CSC_LINK` | Code signing certificate (.p12), base64-encoded |
| `CSC_KEY_PASSWORD` | Certificate password |
| `APPLE_ID` | Apple ID email for notarization |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for notarization |
| `APPLE_TEAM_ID` | Apple Developer team ID |

`GITHUB_TOKEN` is provided automatically by GitHub Actions.

---

## 5. Local Build (for testing)

Build locally without publishing:

```bash
# macOS
npm run build:mac

# Output: dist/ directory with DMG and ZIP
```

---

## 6. Checklist

Before pushing a release tag, verify:

- [ ] `package.json` version is bumped
- [ ] Tag matches version (e.g. `v0.0.2` ↔ `"version": "0.0.2"`)
- [ ] All changes are committed and pushed to `main`
- [ ] GitHub Secrets are configured (first release only)

After the release:

- [ ] GitHub Actions workflow completed successfully
- [ ] Artifacts (DMG, ZIP) appear in GitHub Releases
- [ ] Existing app detects the update on launch

---

## 7. Troubleshooting

| Problem | Cause | Fix |
|---------|-------|-----|
| Workflow not triggered | Tag doesn't match `v*` | Use `v` prefix: `v0.0.2` |
| Build fails on CI | Missing secrets | Configure GitHub Secrets |
| App doesn't detect update | Version not bumped | Ensure `package.json` version > current |
| Notarization fails with `Code=-1009` or `No network route` | Runner cannot reach Apple notarization endpoint | Re-run workflow. If repeated, inspect preflight connectivity logs and GitHub Status/Apple service status |
| Notarization fails with HTTP `401/403` | Invalid Apple credentials or permission issue | Verify `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, and account access |
| DMG not code-signed | Missing certificate | Check `CSC_LINK` and `CSC_KEY_PASSWORD` |

### Failure Classification (CI logs)

- `NSURLErrorDomain Code=-1009` + `No network route`:
  - Network path issue between runner and Apple endpoint
  - Workflow retries this case only
- HTTP `401/403` from notarization API:
  - Credentials/team permission issue
  - No automatic retry
- Signing errors before notarization:
  - Certificate/keychain configuration issue (`CSC_LINK`, `CSC_KEY_PASSWORD`)

### Log Verbosity Control

- Default: concise logs (recommended for normal releases)
- Retry attempts: verbose builder/notarize debug logs enabled automatically
- Force verbose logs from first attempt:
  - Set repository variable `RELEASE_DEBUG=1`
