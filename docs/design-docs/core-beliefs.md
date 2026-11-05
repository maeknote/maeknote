# Core Beliefs

> Operating principles for AI agents and developers working on MAEK

---

## 1. Agent-First Development

MAEK is designed as an **AI-Native Context Engine**. This means:

- Documentation serves as the primary interface for AI agents
- Code structure prioritizes discoverability and explicit patterns
- Conventions are documented, not assumed

---

## 2. Stateless Mindset

Every interaction starts fresh:

- Do not rely on context from previous conversations
- Treat each session as a blank slate based on documented rules
- Document decisions that should persist across sessions

---

## 3. Review Before Code

Before writing code:

- Read adjacent files to match existing coding style
- Check naming conventions, folder structure, patterns
- Understand context before making changes

---

## 4. Type Safety Over Convenience

- Provide complete and explicit types
- Prefer type aliases and interfaces over `any`
- IPC communication must be fully typed
- Single source of truth for shared types (`src/shared/types.ts`)

---

## 5. Feature Isolation

- Features are self-contained modules
- Import features only through barrel exports (`index.ts`)
- No global state, no cross-feature imports without going through public API
- Feature-specific logic is co-located

---

## 6. Progressive Disclosure

Documentation follows progressive disclosure:

1. **AGENTS.md** - Entry point (map/table of contents)
2. **ARCHITECTURE.md** - System overview
3. **Domain Guides** - Frontend/Design
4. **Feature Docs** - Implementation details

---

## 7. Local-First Philosophy

- Data storage remains local
- User privacy is paramount
- No logging of user payloads
- Users own their data

---

## 8. Local Architecture

- **Shell (Electron Main)**: FS I/O, local indexing, direct LLM API communication
- **Face (Renderer)**: React UI, presentation only

All processing happens locally. Only LLM API calls go external via BYOK.

---

## 9. BYOK (Bring Your Own Key)

- We host *logic* (CPU/bandwidth)
- Users pay for *intelligence* (API keys)
- Keeps costs sustainable and gives users control

---

## 10. Quality Through Documentation

- Document before implementing complex features
- Keep documentation in sync with code
- Include implementation details in feature docs
- Track quality metrics visibly

---

## 11. Data in the App, Views by Skills

**The app owns editing the user's data and the contract around it (file formats, indexes, the page API); new ways to view that data are built by agents as skills, and the set of native views does not grow.**

> 앱은 사용자의 데이터를 편집하는 화면과 그 계약(파일 형식, 인덱스, 페이지 API)을 맡고, 그 데이터를 보는 새로운 방식은 에이전트가 스킬로 만든다. 네이티브 보기는 지금보다 늘리지 않는다.

| Native (app) | Skills (`resources/agent-skills/`) |
|---|---|
| Note editor, databases and their four views (table, kanban, calendar, timeline), All notes, backlinks, the link index, the page API | Link graph (`maek-graph`), note queries (`maek-dataview`), slides (`maek-slides`), dashboards and tools (`maek-html`) |

- A request for a new view (a graph, a board of a different shape, a dashboard) becomes a skill or a skill template, not a new native view type.
- When a skill needs data it cannot reach, extend the contract (a page API endpoint, an index), not the app's screens.
- Existing native views stay: they edit data (drag to change status or dates) and their settings live in the database manifest.
