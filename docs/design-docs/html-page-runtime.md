# HTML Page Runtime Design

> Status: Active (2026-10-21 구현). 실행 계획과 남은 일은
> [exec-plans/active/html-page-free-mode.md](../exec-plans/active/html-page-free-mode.md).
> 코드: `src/main/preview/customPages/`.

## Background

Maek Note는 workspace의 `.html`을 `maek-preview://` 프로토콜로 보여주지만 읽기 전용이다
([HTML Preview](../features/html-preview.md)). 사용자가 만든(대부분 AI가 만든) HTML
대시보드·트래커는 버튼으로 JSON·CSV·Markdown 값을 바꿔야 하는데, 지금은 다운로드,
클립보드 복사, 페이지 옆의 `serve.py` 같은 우회 수단을 쓴다. 미리보기는 외부 요청을
막으므로 이 앱 안에서는 그 우회 수단도 동작하지 않는다.

이 문서는 HTML 페이지가 workspace 파일을 안전하게 읽고 쓰는 규약을 정한다. 같은 규약이
웹 버전 maek에 구현돼 있으며, 같은 HTML 폴더는 두 앱에서 같은 결과를 내야 한다.

## Decisions

1. **서버를 따로 띄우지 않는다.** main 프로세스가 기존 `maek-preview://` handler에서
   페이지 API를 처리한다. 포트, 프로세스 수명, 런타임 설치 문제가 없다.
2. **앱 로직은 페이지에, 파일 안전성은 앱에.** 무엇을 보여주고 계산할지는 HTML의
   JavaScript가 정한다. 앱은 경로 검사, 버전 충돌, 백업, 원자적 저장만 맡는다. workspace의
   코드를 main 프로세스에서 실행하지 않는다.
3. **두 가지 모드.** manifest로 범위를 미리 선언한 페이지는 묻지 않고 저장한다. manifest가
   없는 페이지는 자기 폴더 안의 텍스트 파일을, 사용자가 처음 한 번 허용한 뒤 저장한다.
4. **페이지마다 별도 origin.** 페이지 간에 window, storage, 저장 권한이 섞이지 않게 한다.

## Page modes

| 상황 | 모드 |
|---|---|
| `<page>.maek.json`이 이 페이지를 entry로 선언 | manifest |
| `<page>.maek.json`의 entry가 다름 | 오류 |
| 같은 폴더 `maek.page.json`이 이 페이지를 entry로 선언 | manifest |
| 같은 폴더 `maek.page.json`의 entry가 다른 HTML | free |
| manifest 없음 | free |

### Manifest

```json
{
  "schemaVersion": 1,
  "id": "routines",
  "title": "루틴 대시보드",
  "entry": "루틴-대쉬보드.html",
  "assetsRoot": ".",
  "resources": {
    "definition": {
      "path": "routine-workflow/routines.json",
      "format": "json",
      "access": "read-write",
      "maxBytes": 2000000,
      "backup": { "keep": 20 }
    }
  }
}
```

- `id`: `^[a-z0-9][a-z0-9-]{0,63}$`. `title`: 1~120자.
- 경로는 manifest 폴더 기준 상대 경로다. 절대 경로, `..`, 역슬래시, `.maek`는 거부한다.
- resource 이름: `^[a-z][a-z0-9-]{0,63}$`, 최대 64개.
- `format`: `json` | `text`. `access`: `read`(기본) | `read-write`.
- `maxBytes`: 기본 1 MiB, 최대 8 MiB. `backup.keep`: 기본 20, 최대 100.
- resource 파일은 mount 시점에 일반 파일로 있어야 한다. symlink는 거부한다.
- manifest 파일은 정적 asset으로 내려주지 않는다(404).

## URL and origin

```text
maek-preview://p-<page hash>/_pages/<mount>/<workspace 상대 경로>
예: maek-preview://p-3fa1…/_pages/k3f…/005_Routines/루틴-대쉬보드.html
```

- **host**: `p-` + `sha256(workspace 실제 경로 + "\0" + 페이지 경로)`의 앞 32 hex. 같은
  페이지는 앱을 다시 켜도 같은 origin이라 localStorage가 남고, 다른 페이지와는 origin이
  달라 서로의 window·storage에 접근할 수 없다. 커스텀 프로토콜이므로 hostname 해석이나
  보안 컨텍스트 문제가 없다(`secure: true` 권한).
- **mount**: 192-bit 난수, 메모리에만 있다. 탭이 닫히면 해제한다. mount는 자기 페이지의
  host에서 온 요청만 받는다. 다른 host로 같은 mount를 불러 그 origin의 storage를 읽는
  일을 막기 위해서다.
- **경로**: workspace 경로 구조를 그대로 따른다. 상대 URL(`../shared/style.css`)이 정적
  미리보기와 같게 해석된다. 루틴 HTML 같은 기존 페이지는
  `location.pathname.startsWith("/_pages/")`로 모드를 고르므로 `/_pages/` 접두사를 지킨다.
- **`_api`**: 경로의 첫 `_api` segment를 API로 본다. 대상 파일은 `_api` 앞 디렉터리 기준이다.
  `_api`라는 폴더 안의 HTML은 열 수 없다.
- mount 안에서 링크로 이동한 다른 HTML은 같은 mount 권한을 쓴다.
- **출처 확인**: Electron 39는 protocol handler에 `Origin`·`Sec-Fetch-Site`·`Referer`를 넘기지
  않는다(직접 확인함). 그래서 다른 페이지가 보낸 저장을 막는 실제 장치는 "mount ID는 그 페이지와
  앱 창만 안다"는 점과 mount·host 결합이다. 헤더가 오면 다른 origin의 쓰기를 거부하는 검사는
  남겨 둔다. API 응답에는 `Access-Control-Allow-Origin`을 붙이지 않아 다른 origin이 읽을 수 없다.

## Page API

| 요청 | 모드 | 응답 |
|---|---|---|
| `GET _api/health` | 공통 | `{ ok, apiVersion: 1, mode, pageId, writable, granted }` |
| `GET _api/resources/<name>` | manifest | 원문, `ETag` |
| `PUT _api/resources/<name>` `{ baseVersion, content }` | manifest | `{ ok, versions: { <name>: v } }` |
| `GET _api/files/<path>` | free | 원문, `ETag`. text는 항상 `text/plain` |
| `PUT _api/files/<path>` `{ baseVersion \| null, content }` | free | `{ ok, versions: { <path>: v } }` |
| `POST _api/transaction` `{ writes: [{ resource \| path, baseVersion, content }] }` | 공통 | `versions` 키는 resource 이름 또는 요청한 path |
| `GET _api/page.js` | 공통 | 작성 helper (아래) |

오류는 `{ error, message, reason? }`다.

| 상태 | `error` |
|---|---|
| 400 | `bad_request` (잘못된 경로, symlink, 일반 파일 아님) |
| 403 | `forbidden`, `out_of_scope`, `permission_denied`, `read_only` |
| 404 | `not_found`, `mount_not_found`, `resource_not_found` |
| 409 | `conflict` (`reason`: `changed` \| `deleted`) |
| 413 | `too_large` |
| 415 | `unsupported_format` |
| 422 | `invalid_json`, `invalid_text` |

## Write rules

- **버전**: `"sha256-<hex>"`. 저장 요청의 `baseVersion`이 디스크의 현재 버전과 다르면 409.
  강제 덮어쓰기는 없다. `baseVersion: null`은 파일이 없을 때만 만든다(hard link로 원자적
  생성, 상위 폴더는 있어야 함). manifest resource는 새로 만들지 않는다.
- **JSON**: 값이면 `JSON.stringify(value, null, 2) + "\n"`, 문자열이면 JSON 검사 후 그대로.
- **text**: UTF-8 문자열 그대로. 원본이 UTF-8 BOM으로 시작했고 새 내용에 없으면 붙인다
  (`Response.text()`가 BOM을 지우고, 엑셀은 BOM으로 UTF-8을 판단한다).
- **free 범위**: 페이지 폴더와 그 하위 폴더. workspace 루트의 페이지는 workspace 전체다.
- **free 거부**: 범위 밖(`out_of_scope`), `.maek`, 탐색기 제외 경로, symlink가 낀 경로,
  `maek.page.json`·`*.maek.json`·`.maek-database.json`(`forbidden`).
- **free 형식**: `.json` / `.html .htm .csv .tsv .md .markdown .txt .yaml .yml`, 파일당 8 MiB.
- **transaction**: 최대 16개, 같은 파일 두 번 금지. workspace lock 안에서 ① 모든 버전 확인
  ② 임시 파일 작성 ③ 원본 백업 ④ 교체 ⑤ 실패 시 교체한 파일 복원·만든 파일 삭제.
- **백업**: manifest는 `.maek/custom-page-backups/<id>/<resource>/`, free는
  `.maek/custom-page-backups/files/<path>/`. 파일명 `<ms>-<uuid><ext>`, 최신 N개만 남긴다.

## Permission flow (free pages)

```text
페이지 PUT ──> 허용 기록 있음? ── 예 ──> 저장
                 │ 아니오
                 v
       대기 요청 (mount당 1개, 최대 60초, workspace lock 밖)
                 │ main → renderer IPC
                 v
       미리보기 위 배너 [Allow] [Deny]
                 │ renderer → main IPC
                 v
 허용: 기록 → 저장 / 거부: 이 mount는 계속 거부 / 시간 초과·탭 닫힘: 403 permission_denied
```

- 결정은 renderer IPC로만 한다. 페이지는 IPC에 접근할 수 없으므로 스스로 허용할 수 없다.
  배너는 iframe의 postMessage를 받지 않는다.
- 같은 페이지의 다른 mount(여러 패널) 요청도 허용 한 번으로 함께 풀린다. 툴바에서 허용하면
  거부 상태도 풀린다.
- 허용 기록은 기기 로컬 앱 저장소
  `<userData>/.maek/custom-page-grants/<워크스페이스 실제 경로의 SHA-256>.json`에 저장한다.
  형식은 `{ "version": 2, "root": "<실제 경로>", "pages": { "<페이지 경로>": { "grantedAt": <ms> } }, "reads": {} }`이며
  저장·조회 권한을 분리한다. main이 저장소를 생성해 Host에 주입하며, 미리보기와 외부 브라우저 API가
  같은 인스턴스를 사용한다. 워크스페이스의 기존 `.maek/custom-page-grants.json`은 읽거나 이전하지
  않으므로 다음 권한 사용 때 한 번 다시 승인받는다. 앱 안의 이동·이름 변경은 기록을 따라 옮기고, 앱 안의 삭제는
  지운다. HTML 내용이 바뀌어도 허용은 유지한다. 외부(Finder) 폴더 이름 변경은 이 앱에 이름 변경
  감지가 없어 아직 따라가지 않는다(다시 허용해야 함).
- manifest 페이지는 허용을 묻지 않는다.
- 문서는 스키마·버전·워크스페이스 실제 경로를 검증한다. 같은 워크스페이스의 변경을 직렬화하고
  0600 임시 파일에 기록한 뒤 rename한다. 기록 실패 시 승인 요청을 허용으로 완료하지 않는다.
  앱 보호 폴더 `.maek`는 상위 폴더가 워크스페이스여도 HTML 경로 규칙으로 보호하고,
  해당 보호 폴더 또는 하위 폴더를 루트로 하는 mount는 거부한다.
  이 경계는 워크스페이스 데이터로 사용자 승인을 위조하는 경로를 막으며, 동일 사용자 권한의
  악성 로컬 프로세스에 대한 무결성 보장은 제공하지 않는다.

## Self-save

mount는 자기가 저장한 페이지 HTML의 hash를 최근 20개 기억한다. 열린 HTML 파일이 바뀌면
renderer가 main에 현재 파일이 그 mount의 저장인지 묻는다(main이 현재 파일의 sha256을 계산해
비교). 자기 저장이면 다시 불러오지 않고 "새 버전 [Reload]" 배너만 보인다. 외부 편집기의
변경은 지금처럼 자동 새로고침한다.

## Authoring helper

`_api/page.js`는 위 API를 감싼 작은 스크립트다. 페이지는
`<script src="_api/page.js"></script>`로 불러온다(어느 폴더 깊이에서도 같은 상대 경로).
버전 관리, 409 충돌, 허용 거부, 새 파일, 묶음 저장을 한 가지 방식으로 처리하게 해서 AI가
만든 페이지가 오류를 무시하고 저장된 척하는 일을 줄인다. 앱 밖에서 열면 스크립트가 없으므로
페이지는 `window.MaekPage`가 있는지 먼저 확인한다. 상세 API는 웹 버전과 같게 유지한다.

## Network

미리보기의 외부 http·ws 요청 차단(`onBeforeRequest`)은 유지한다. 웹 버전의 free 페이지는
CDN·외부 API를 쓸 수 있으므로, 외부 자원을 쓰는 페이지는 이 앱에서 다르게 동작한다. 이
차이는 [HTML Preview](../features/html-preview.md)에 남긴다.

## Alternatives considered

| 대안 | 채택하지 않은 이유 |
|---|---|
| 페이지마다 `serve.py` 같은 서버를 자동 실행 | 포트·프로세스·런타임 설치·로그 관리, 임의 코드 실행 |
| 웹 버전 서버(Fastify)를 앱 안에서 함께 실행 | 파일 감시·SQLite·인덱스 중복, 포트와 수명 관리 |
| 페이지가 제공한 서버 코드를 main에서 실행 | workspace 코드가 파일 권한을 갖게 됨 |
| 모든 HTML에 허용 없이 쓰기 권한 | 받은 HTML을 열기만 해도 파일이 바뀌고, HTML 쓰기로 다른 페이지에 퍼질 수 있음 |
| 모든 페이지가 workspace 단위 origin 공유 | 허용받지 않은 페이지가 같은 창의 허용된 페이지 window를 통해 저장할 수 있음(웹 버전에서 재현됨) |

## Compatibility with the web version

- 같은 manifest, 같은 `_api`, 같은 오류 코드, 같은 허용 기록·백업 위치를 쓴다.
- 차이: 저장 결정은 IPC(웹은 앱 origin의 HTTP), 외부 네트워크 차단, origin 형식.
- 두 구현은 같은 fixture와 기대 응답 목록(계약 테스트)으로 맞춘다. 웹 구현의 위치는
  maek 저장소의 `server/features/custom-pages/`다.

## Document path boundary enforcement

Page document paths use `workspaceTarget` for free files and manifest resources.
It rejects parent symlinks and case variants of protected metadata names. Internal
manifest discovery and backup writes use their existing workspace-containment
checks rather than the page document policy. Every document reference carries a
required validator, rerun before reads, preparation and commit; mounts do not cache
path authorization. Normal manifest automatic writes remain supported.

The shared Markdown walker checks the real starting directory and each ancestor
through `fs/workspacePath.ts`. Query refresh also validates files before using
cached results. Filesystem checks and subsequent I/O are separate operations;
concurrent replacement by another local process is not made atomic by rechecking.
