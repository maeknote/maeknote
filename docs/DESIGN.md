# 디자인 시스템 가이드

> UI 디자인 토큰, 스타일링 규칙, 컴포넌트 패턴

**중요**: 모든 스타일링 결정은 **반드시** 이 디자인 시스템을 따라야 합니다.

---

## 1. 디자인 시스템 위치

모든 디자인 토큰과 공유 UI 컴포넌트는 `FE/src/renderer/shared/`에 중앙화:

| 디렉토리 | 용도 |
|----------|------|
| `shared/design/tokens/` | TypeScript 디자인 토큰 (colors, typography, effects) |
| `shared/design/css/` | CSS 변수, 효과, 전역 스타일 |
| `shared/components/` | 공유 UI 컴포넌트 (Button, Header, Toast 등) |

### CSS 파일 구조

| 파일 | 용도 |
|------|------|
| `css/index.css` | 진입점 - 모든 CSS와 Tailwind 지시어 import |
| `css/variables.css` | CSS 커스텀 속성 (colors, shadows, radius 등) |
| `css/effects.css` | 재사용 가능한 효과 클래스 (glass-surface, menu-item 등) |
| `css/global.css` | Body, root, code 요소, Electron 윈도우 컨트롤 |

CSS 진입점(`index.css`)은 `main.tsx`에서 직접 import됩니다.

---

## 2. 디자인 토큰 사용

### TypeScript/React에서

```typescript
import { colors, typography, effects } from '@renderer/shared/design'

// 토큰 값에 직접 접근
const primaryColor = colors.accent.red // '#C04E3E'
const fontStack = typography.fontFamily.sans
```

### CSS/Tailwind에서

```css
/* CSS 변수 사용 */
.my-element {
  color: var(--color-maek-red);
  background: var(--glass-bg);
  box-shadow: var(--shadow-floating);
}
```

```tsx
/* Tailwind 클래스 사용 */
<div className="text-maek-red bg-warm-vellum shadow-floating" />
```

### Glass Surface 효과

팝오버/메뉴 배경에는 미리 정의된 glass surface 클래스 사용:

```css
.my-popover {
  /* backdrop blur, border, shadow 적용 */
  @apply glass-surface;
  border-radius: var(--radius-2xl);
}
```

또는 CSS 클래스 직접 사용:

```tsx
<div className="glass-surface">...</div>
```

---

## 3. 스타일링 시스템

- **Tailwind CSS** (JIT 모드) — 클래스 목록을 읽기 쉽게 유지
- `shared/design/css/variables.css`의 테마 토큰에 **CSS 변수** 사용
- **Shadcn/UI** 컴포넌트를 베이스로, Tailwind로 커스터마이즈
- 공유 컴포넌트 import: `import { Button } from '@renderer/shared/components'`

---

## 4. 색상 팔레트

### 패널 배경

| 패널 | 색상 | CSS 변수 |
|------|------|----------|
| Editor (중앙) | `#FFFFFF` | `--color-paper-white` |
| Explorer (왼쪽) | `#F9F9F8` | `--color-fog-grey` |
| ChatPanel (오른쪽) | `#F2F2F0` | `--color-warm-concrete` |

### 텍스트 색상

| 용도 | 색상 | CSS 변수 |
|------|------|----------|
| 기본 | `#171717` | `--color-neutral-ink` |
| 보조 | `#6B7280` | `--color-muted-text` |
| 플레이스홀더 | `#9ca3af` | `--color-text-tertiary` |

### 액센트 (동적 키 컬러)

액센트 색상은 설정 > 일반 > 키 컬러에서 사용자가 설정 가능합니다.

| 색상명 | 기본값 | CSS 변수 |
|--------|--------|----------|
| Maek Red (기본) | `#C04E3E` | `--color-maek-red` |
| Blue | `#3E6BC0` | `--color-swiss-red` |
| Green | `#3E8C5C` | `--color-swiss-red` |
| Purple | `#6B3EC0` | `--color-swiss-red` |
| Orange | `#C07A3E` | `--color-swiss-red` |
| Pink | `#C03E7A` | `--color-swiss-red` |

`--color-swiss-red` CSS 변수는 settings 기능의 `applyKeyColor()`를 통해 런타임에 동적으로 업데이트됩니다. 사용자 커스터마이제이션을 지원하려면 액센트 색상에 항상 이 변수를 사용하세요.

### Destructive

| 용도 | CSS 변수 |
|------|----------|
| 파괴적 액션 | `--color-destructive` (`#dc2626`) |

---

## 5. 타이포그래피

| 용도 | 폰트 | CSS 변수 |
|------|------|----------|
| 인터페이스 (메뉴, 사이드바, 버튼) | Inter + Pretendard | `var(--font-sans)` |
| 컨텍스트 & 데이터 (태그, 파일 경로, 코드) | JetBrains Mono | `var(--font-mono)` |
| 에디터 본문 | Inter + Pretendard | `var(--font-sans)` |

---

## 6. 효과

### Border Radius 스케일

| 크기 | 값 | 용도 |
|------|-----|------|
| sm | `4px` | 작은 요소 |
| md | `6px` | 메뉴 아이템 |
| lg | `8px` | 큰 아이템 |
| xl | `10px` | 툴바 |
| 2xl | `14px` | 컨텍스트 메뉴, 팝오버 |

### 그림자

| 이름 | 용도 |
|------|------|
| `--shadow-floating` | 플로팅 요소 |
| `--shadow-panel` | 글래스 패널 |
| `--glass-shadow` | 리퀴드 글래스 메뉴 |

### 트랜지션

| 이름 | 지속 시간 | 용도 |
|------|----------|------|
| `--transition-fast` | 120ms | Hover, active 상태 |
| `--transition-normal` | 150ms | 메뉴 가시성 |

---

## 7. 포커스 상태

- **포커스 링 없음** — 모든 인터랙티브 요소는 포커스 시 `outline: none`
- Tailwind `ring-*` 또는 `focus-visible:ring-*` 유틸리티 사용 금지
- 키보드 네비게이션에는 미묘한 배경 사용: `bg-black/[0.06]`
- 트리 아이템에는 maek-red 아웃라인 사용: `outline: 2px solid var(--color-maek-red)`

---

## 8. 새 토큰 추가

1. `shared/design/tokens/`의 적절한 파일에 TypeScript 토큰 추가
2. `shared/design/css/variables.css`에 CSS 변수 추가
3. 필요시 `tailwind.config.js`에 Tailwind 매핑 추가
4. 이 문서 업데이트

---

## 관련 문서

- [docs/FRONTEND.md](./FRONTEND.md) - 프론트엔드 아키텍처 및 규칙
- [docs/features/](./features/) - 기능별 문서
