import type { ChatMessage, Session } from './types'

// ─── Mock Sessions ───────────────────────────────────────────

export const MOCK_SESSIONS: Session[] = [
  {
    id: 'session-1',
    title: 'React 성능 최적화 방법',
    createdAt: Date.now() - 86400000,
    updatedAt: Date.now() - 3600000,
  },
  {
    id: 'session-2',
    title: 'Python FastAPI 세팅 가이드',
    createdAt: Date.now() - 172800000,
    updatedAt: Date.now() - 86400000,
  },
  {
    id: 'session-3',
    title: 'Electron IPC 아키텍처 설계',
    createdAt: Date.now() - 259200000,
    updatedAt: Date.now() - 172800000,
  },
]

// ─── Mock Messages (per session) ─────────────────────────────

export const MOCK_MESSAGES: Record<string, ChatMessage[]> = {
  'session-1': [
    {
      id: 'msg-1-1',
      role: 'user',
      content: 'React 앱의 렌더링 성능을 개선하려면 어떻게 해야 하나요?',
      timestamp: Date.now() - 86400000,
    },
    {
      id: 'msg-1-2',
      role: 'assistant',
      content:
        'React 성능 최적화를 위한 주요 방법들입니다:\n\n1. **React.memo**로 불필요한 리렌더링 방지\n2. **useMemo / useCallback**으로 비용이 큰 연산 캐싱\n3. **가상화(Virtualization)** — 대규모 리스트에 `react-window` 사용\n\n> 핵심은 "측정 후 최적화"입니다. React DevTools Profiler를 먼저 활용하세요.',
      timestamp: Date.now() - 86300000,
    },
  ],
  'session-2': [
    {
      id: 'msg-2-1',
      role: 'user',
      content: 'FastAPI 프로젝트를 처음 세팅하는 방법을 알려주세요.',
      timestamp: Date.now() - 172800000,
    },
    {
      id: 'msg-2-2',
      role: 'assistant',
      content:
        'FastAPI 프로젝트 초기 세팅 방법입니다:\n\n```bash\npython -m venv venv\nsource venv/bin/activate\npip install fastapi uvicorn\n```\n\n그리고 `main.py`를 작성합니다:\n\n```python\nfrom fastapi import FastAPI\n\napp = FastAPI()\n\n@app.get("/")\ndef root():\n    return {"message": "Hello World"}\n```\n\n`uvicorn main:app --reload`로 실행하면 됩니다.',
      timestamp: Date.now() - 172700000,
    },
  ],
}

// ─── Rule-based Mock Responses ───────────────────────────────

const RESPONSE_RULES: { keywords: string[]; response: string }[] = [
  {
    keywords: ['코드', 'code', '예제', 'example'],
    response:
      '다음은 간단한 React 컴포넌트 예제입니다:\n\n```tsx\nimport { useState } from "react"\n\nfunction Counter() {\n  const [count, setCount] = useState(0)\n\n  return (\n    <div>\n      <p>Count: {count}</p>\n      <button onClick={() => setCount((c) => c + 1)}>\n        Increment\n      </button>\n    </div>\n  )\n}\n\nexport default Counter\n```\n\n`useState`를 사용해 로컬 상태를 관리하고, 버튼 클릭 시 카운트가 증가합니다.',
  },
  {
    keywords: ['표', 'table', '비교'],
    response:
      '주요 상태 관리 라이브러리를 비교한 표입니다:\n\n| 라이브러리 | 번들 크기 | 러닝 커브 | 보일러플레이트 |\n|-----------|----------|----------|-------------|\n| Zustand | ~1KB | 낮음 | 매우 적음 |\n| Redux Toolkit | ~11KB | 중간 | 적음 |\n| Jotai | ~3KB | 낮음 | 매우 적음 |\n| MobX | ~16KB | 중간 | 중간 |\n\n**Zustand**이 번들 크기와 간결함 면에서 가장 가볍습니다.',
  },
  {
    keywords: ['리스트', 'list', '목록'],
    response:
      '체크리스트 형태로 정리해 드릴게요:\n\n- **프로젝트 구조 설계** — 기능 기반 폴더 구조 추천\n- **상태 관리 선택** — Zustand 또는 Jotai\n- **스타일링** — Tailwind CSS + Shadcn/UI\n- **테스트** — Vitest + Testing Library\n- **빌드** — Vite (빠른 HMR)\n\n> 이 중 가장 중요한 것은 *프로젝트 구조*입니다. 초기에 잘 잡아야 나중에 유지보수가 쉬워집니다.',
  },
  {
    keywords: ['안녕', 'hello', 'hi', '반가'],
    response:
      '안녕하세요! 무엇을 도와드릴까요?\n\n다음과 같은 것들을 도와드릴 수 있습니다:\n\n1. **코드 작성** 및 리뷰\n2. **기술 질문** 답변\n3. **아키텍처 설계** 상담\n4. **디버깅** 도움',
  },
]

const DEFAULT_RESPONSE =
  '질문에 대해 답변드리겠습니다.\n\n이 주제에 대해 몇 가지 핵심 포인트를 정리하면:\n\n1. **명확한 요구사항 정의**가 가장 중요합니다\n2. 작은 단위로 **반복적(iterative)**으로 진행하세요\n3. 항상 **테스트**를 함께 작성하는 것이 좋습니다\n\n더 구체적인 질문이 있으시면 알려주세요!'

export function getMockResponse(userMessage: string): string {
  const lower = userMessage.toLowerCase()
  for (const rule of RESPONSE_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return rule.response
    }
  }
  return DEFAULT_RESPONSE
}
