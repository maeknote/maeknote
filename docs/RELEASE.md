# 배포 절차 (코드 업데이트 후)

현재 코드베이스 기준으로, 코드 반영 이후 실제 배포에 필요한 단계만 정리했습니다.

## 1. 버전 업데이트

`package.json`의 `version`을 배포할 버전으로 올립니다.

중요:
- 릴리즈 태그는 `v<version>`으로 자동 생성됩니다.
- `RELEASE_TAG` 수동 오버라이드는 불가합니다.

## 1a. 릴리즈 노트 작성

`docs/release-notes/v<version>.md` 파일에 유저 사이드 기능 중심으로 릴리즈 노트를
작성합니다. 이 파일이 존재하면 `npm run release:publish` 단계에서 자동으로
`--notes-file`로 전달되어 GitHub 릴리즈에 인라인 반영됩니다.

포맷 예시:

```markdown
**New Features**

- Area: short user-facing description
- Area: short user-facing description

**Improvements**

- Area: what got better and why it matters

**Bug Fixes**

- Area: what was fixed
```

참고:
- 파일이 없으면 `Release v<version>`이라는 기본 문구로 fallback됩니다.
- `RELEASE_NOTES_FILE` 환경 변수로 경로를 명시적으로 덮어쓸 수 있습니다.
- 이미 존재하는 릴리즈에 대해 `publish` 스크립트를 재실행하면 현재 노트 파일
  내용으로 `gh release edit --notes-file`이 수행되어 노트가 갱신됩니다.

## 2. `dev` 반영

```bash
git checkout dev
git pull origin dev
# 코드 변경 반영 후
git add .
git commit -m "build: <release summary>"
git push origin dev
```

## 3. `main` 반영

```bash
git checkout main
git pull origin main
git merge --ff-only dev
git push origin main
```

## 4. 로컬 배포 인증 정보 로드

```bash
set -a
source ~/Documents/maeknote/release.env
set +a
gh auth status -h github.com
```

필수 환경 변수:
- `CSC_LINK`
- `CSC_KEY_PASSWORD`
- `APPLE_ID`
- `APPLE_APP_SPECIFIC_PASSWORD`
- `APPLE_TEAM_ID`

옵션 환경 변수:
- `RELEASE_REPO` (기본값: `maeknote/maeknote-release`)

## 5. 이전 산출물 정리 (로컬 누적 방지)

```bash
rm -f dist/maeknote.dmg \
  dist/latest-mac.yml \
  dist/maeknote-*-mac.zip \
  dist/*.blockmap
```

목적:
- 버전별 zip/blockmap이 `dist/`에 누적되는 문제를 방지
- 업로드 스크립트가 "zip 1개만 존재" 조건을 안정적으로 만족

## 6. 릴리즈 빌드

```bash
npm ci
npm run release:build:mac
```

## 7. 빌드 산출물 확인

```bash
ls -lh dist/maeknote.dmg dist/maeknote-*-mac.zip dist/latest-mac.yml
```

확인 기준:
- `maeknote.dmg` 존재
- `maeknote-*-mac.zip` 1개만 존재
- `latest-mac.yml` 존재

## 8. 노타라이제이션 제출 (`.dmg` + `.zip`, 빌드 직후)

```bash
ZIP_PATH="$(ls dist/maeknote-*-mac.zip)"
xcrun notarytool submit dist/maeknote.dmg \
  --apple-id "$APPLE_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID"

xcrun notarytool submit "$ZIP_PATH" \
  --apple-id "$APPLE_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID"
```

확인 기준:
- `DMG_SUBMISSION_ID`와 `ZIP_SUBMISSION_ID` 둘 다 발급되어야 함
- 두 id를 모두 별도로 기록

## 9. 세션 종료 (공증 처리 대기)

공증은 즉시 끝나지 않을 수 있으므로, 두 submission id를 기록한 뒤 여기서 세션을 종료한다.

## 10. 새 세션에서 공증 완료 대기 (`.dmg` + `.zip`)

```bash
DMG_SUBMISSION_ID="<maeknote.dmg submission id>"
ZIP_SUBMISSION_ID="<maeknote-*-mac.zip submission id>"

xcrun notarytool wait "$DMG_SUBMISSION_ID" \
  --apple-id "$APPLE_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID"

xcrun notarytool wait "$ZIP_SUBMISSION_ID" \
  --apple-id "$APPLE_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID"
```

확인 기준:
- 두 `wait` 결과가 모두 `Accepted`
- `Invalid` 또는 `Rejected`인 경우 업로드 중단 후 로그 확인

```bash
xcrun notarytool log "$DMG_SUBMISSION_ID" \
  --apple-id "$APPLE_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID"

xcrun notarytool log "$ZIP_SUBMISSION_ID" \
  --apple-id "$APPLE_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID"
```

## 11. `.dmg` 스테이플 및 검증

```bash
xcrun stapler staple dist/maeknote.dmg
xcrun stapler validate dist/maeknote.dmg
```

확인 기준:
- `validate`가 성공해야 함
- `does not have a ticket stapled`가 나오면 업로드 중단 후 공증 완료 상태부터 재확인

## 12. 런타임 의존성 포함 확인 (`zod`)

```bash
APP_PATH="$(find dist -maxdepth 3 -name 'Maek Note.app' | head -n 1)"
ASAR_PATH="$APP_PATH/Contents/Resources/app.asar"
npx asar list "$ASAR_PATH" | rg "node_modules/zod"
```

확인 기준:
- 출력에 `node_modules/zod`가 포함되어야 함
- 미포함 시 배포 중단 후 의존성/빌드 절차 재확인

## 13. 업데이트 호환성 게이트

자동 업데이트는 새 앱 코드가 아니라 **이미 설치된 구버전 앱의 updater**가 새
`maeknote-*-mac.zip`을 해석하고 압축 해제한 뒤 교체하는 방식으로 동작한다.
따라서 릴리즈 전에는 새 ZIP 자체의 무결성뿐 아니라, 기존 updater와 충돌할 수
있는 패키징 변경 여부를 반드시 확인한다.

### 13a. ZIP payload 구조 검증

```bash
ZIP_PATH="$(ls dist/maeknote-*-mac.zip)"
node scripts/release/verify-mac-update-zip.mjs "$ZIP_PATH"
```

확인 기준:
- `ditto -x -k` 압축 해제가 성공해야 함
- `app.asar.unpacked/resources/onboarding-guide`가 없어야 함
- `onboarding-guide/.maek`와 `database.sqlite`가 없어야 함

### 13b. 패키징/updater 위험 변경 확인

최근 공개 릴리즈 이후 아래 파일/설정이 바뀌었는지 확인한다.

```bash
git diff --name-only HEAD~20..HEAD | rg '^(electron-builder.yml|electron.vite.config.ts|package-lock.json|package.json|src/main/updater.ts|scripts/release/|resources/)'
git diff HEAD~20..HEAD -- electron-builder.yml electron.vite.config.ts package.json package-lock.json src/main/updater.ts scripts/release
```

위험 변경에 해당하는 예:
- `asarUnpack`, `extraResources`, `files`, `afterSign`, notarization/signing 설정 변경
- Electron, `electron-builder`, `electron-updater`, Squirrel 관련 의존성 변경
- native `.node`/binary 추가, 이동, 재서명 방식 변경
- `app.asar.unpacked`에 들어가는 리소스 추가
- generated state, cache, SQLite DB, workspace/user-data 성격 파일이 app bundle에 포함
- `quitAndInstall`, update check/download/install 흐름 변경

확인 기준:
- 위험 변경이 없으면 다음 단계로 진행
- 위험 변경이 있으면 릴리즈 노트/최종 보고에 명시하고, 가능한 경우 먼저
  updater bridge release로 분리
- 위험 변경이 app bundle 구조를 바꾸는 경우, 최소 직전 공개 버전과 알려진
  설치 기준 버전에서 실제 업데이트 smoke test를 통과해야 함

### 13c. 실제 구버전 업데이트 smoke test

가능한 경우 아래 기준 앱에서 새 릴리즈로 실제 업데이트를 수행한다.

필수 기준:
- 직전 공개 릴리즈
- 현재 사용자가 많이 보유한 알려진 기준 버전이 있으면 포함
  - 예: `1.0.7`은 `1.0.8+` 구조 변경 전 기준 버전이므로 유지

검증 절차:
1. 기준 버전을 `/Applications/Maek Note.app`에 설치
2. 앱에서 업데이트 확인/다운로드/재시작 설치 수행
3. `/Applications/Maek Note.app/Contents/Info.plist`의
   `CFBundleShortVersionString`이 새 버전인지 확인
4. `~/Library/Caches/com.maeknote.app.ShipIt/ShipIt_stdout.log`에 새 설치 성공
   기록이 있는지 확인
5. `~/Library/Application Support/Maek Note/maeknote-app-config.json`의
   `updateState.lastError`가 비어 있는지 확인
6. `~/Library/Logs/DiagnosticReports`에 해당 시점의 `Maek Note*.ips`가 새로
   생기지 않았는지 확인

확인 기준:
- smoke test가 성공해야 “자동 업데이트까지 검증된 릴리즈”로 보고 가능
- 로컬 환경상 smoke test를 실행하지 못한 경우, 최종 보고에 미실행 사유와
  남은 리스크를 명시
- smoke test가 실패하면 새 코드로 해결할 수 있는 문제인지, 구버전 updater가
  새 코드 실행 전에 실패하는 문제인지 구분해서 배포 중단/수동 설치 fallback을
  결정

## 14. 업로드 드라이런

```bash
RELEASE_DRY_RUN=1 npm run release:publish
```

## 15. 실제 업로드

```bash
npm run release:publish
```

## 16. 릴리즈 발행 및 최종 검증

1. `maeknote/maeknote-release`의 생성된 draft release 확인
2. 자산 3종(`maeknote.dmg`, `maeknote-*-mac.zip`, `latest-mac.yml`) 확인
3. Draft를 Publish
4. 앱에서 업데이트 감지/다운로드 동작 확인
5. 가능한 기준 버전에 대해 13c의 실제 업데이트 smoke test 수행
