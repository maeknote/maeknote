# 배포 절차 (코드 업데이트 후)

현재 코드베이스 기준으로, 코드 반영 이후 실제 배포에 필요한 단계만 정리했습니다.

## 1. 버전 업데이트

`package.json`의 `version`을 배포할 버전으로 올립니다.

중요:
- 릴리즈 태그는 `v<version>`으로 자동 생성됩니다.
- `RELEASE_TAG` 수동 오버라이드는 불가합니다.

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

## 5. 릴리즈 빌드

```bash
npm ci
npm run release:build:mac
```

## 6. 빌드 산출물 확인

```bash
ls -lh dist/maeknote.dmg dist/maeknote-*-mac.zip dist/latest-mac.yml
```

확인 기준:
- `maeknote.dmg` 존재
- `maeknote-*-mac.zip` 1개만 존재
- `latest-mac.yml` 존재

## 7. 런타임 의존성 포함 확인 (`zod`)

```bash
APP_PATH="$(find dist -maxdepth 3 -name 'Maek Note.app' | head -n 1)"
ASAR_PATH="$APP_PATH/Contents/Resources/app.asar"
npx asar list "$ASAR_PATH" | rg "node_modules/zod"
```

확인 기준:
- 출력에 `node_modules/zod`가 포함되어야 함
- 미포함 시 배포 중단 후 의존성/빌드 절차 재확인

## 8. 업로드 드라이런

```bash
RELEASE_DRY_RUN=1 npm run release:publish
```

## 9. 실제 업로드

```bash
npm run release:publish
```

## 10. 릴리즈 발행 및 최종 검증

1. `maeknote/maeknote-release`의 생성된 draft release 확인
2. 자산 3종(`maeknote.dmg`, `maeknote-*-mac.zip`, `latest-mac.yml`) 확인
3. Draft를 Publish
4. 앱에서 업데이트 감지 동작 확인
