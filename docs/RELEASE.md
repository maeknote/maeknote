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

## 13. 업로드 드라이런

```bash
RELEASE_DRY_RUN=1 npm run release:publish
```

## 14. 실제 업로드

```bash
npm run release:publish
```

## 15. 릴리즈 발행 및 최종 검증

1. `maeknote/maeknote-release`의 생성된 draft release 확인
2. 자산 3종(`maeknote.dmg`, `maeknote-*-mac.zip`, `latest-mac.yml`) 확인
3. Draft를 Publish
4. 앱에서 업데이트 감지 동작 확인
