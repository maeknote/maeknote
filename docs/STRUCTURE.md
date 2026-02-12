
# [MAEK] System Architecture & Directory Structure (v2: Hybrid-Cloud)

## 1. High-Level Architecture
MAEK adopts a **"Hybrid-Cloud"** architecture. While data storage remains local, the "Brain" (Agent Logic) moves to our managed backend to ensure agility and reduce client weight.

1.  **The Shell (Electron Main):** Handles FS I/O, Local Indexing, and API Communication.
2.  **The Face (Renderer):** React + Tiptap. Purely presentation.
3.  **The Brain (Cloud Server):** A centralized API server that hosts the Agent Logic. It processes requests using the user's API Key (BYOK).

## 2. Directory Structure (`/maek-monorepo`)

/maek-monorepo
├── /apps
│   ├── /desktop-client       # [Electron App]
│   │   ├── /.maek            # [Local Shadow] Hidden folder in USER'S project root
│   │   │   ├── structure.json # Global dependency graph & file relationships
│   │   │   └── maek.vec      # Local Vector Index (sqlite-vec)
│   │   │
│   │   ├── /src
│   │   │   ├── /main         # [Shell] Node.js
│   │   │   │   ├── /fs       # File Watcher (Chokidar) -> Parses YAML Frontmatter
│   │   │   │   ├── /net      # API Client (Axios) -> Connects to MAEK Server
│   │   │   │   └── /index    # Local Vector Search Logic
│   │   │   │
│   │   │   └── /renderer     # [Face] React + Tiptap
│   │   │       ├── /editor   # Markdown + YAML Frontmatter Editor
│   │   │       └── /chat     # UI that forwards inputs to Main process
│   │   │
│   │   └── package.json
│   │
│   └── /server               # [The Brain] Python/Node.js Backend
│       ├── /core             # Agent Logic (Prompts, Chains)
│       ├── /api              # Endpoints (/v1/chat, /v1/reason)
│       └── /services         # LLM Clients (OpenAI, Anthropic wrappers)
│
└── /packages                 # Shared Logic (Types, Utilities)
    ├── /maek-parser          # Markdown + YAML parser (Shared by Client & Server)
    └── /maek-types           # TypeScript Interfaces



## 3. Data Strategy

### A. File Format (User Visible)

* **Format:** Standard Markdown (`.md`) with **YAML Frontmatter**.
* **Philosophy:** "Files are the Source of Truth."
```markdown
---
title: "Product Vision"
tags: ["strategy", "mvp"]
status: "draft"
last_modified: 2024-05-20
---
# Content starts here...


### B. `.maek` Folder (Hidden Structure)

* **Role:** Stores workspace configuration and the "Connective Tissue" that Markdown cannot express.
* **Location:** Created in each workspace root folder when opened.
* **Contents:**
1. **`config.json`:** Workspace metadata (version, name, createdAt). Managed by `maekManager.ts`.
2. **`structure.json`:** The "Knowledge Graph." Maps connections between files (backlinks, folder hierarchy) to assist the Agent. (Planned)
3. **`maek.vec`:** Local embeddings of user files. (Keeps search fast & cheap). (Planned)

**Workspace Registry:**
- All opened workspaces are registered in `electron-store` (`maekWorkspaces` array).
- Each workspace entry contains `{ path, name }`.
- Managed via IPC: `workspace:register`, `workspace:unregister`, `workspace:getAll`.



## 4. Key Data Flows (Modified)

### A. The "Sync" Loop (Indexing)

* **Trigger:** User saves a file.
* **Client Action:**
1. Extracts YAML + Content.
2. Updates `.maek/structure.json` (Relationships).
3. Updates `.maek/maek.vec` (Embeddings).


* **Server Action:** *None.* (Indexing remains 100% Local for speed).

### B. The "Agent" Loop (Execution)

* **Trigger:** User asks a question in Chat.
* **Client Action (Retrieval):**
1. Searches local `.maek/maek.vec` for relevant context.
2. Reads `structure.json` for structural context.
3. **Payload:** Sends [User Query + Retrieved Context + User API Key] to Server.


* **Server Action (Reasoning):**
1. Receives Payload.
2. Executes Prompt Engineering / Chain-of-Thought.
3. Calls LLM Provider (OpenAI/Anthropic) using **User's Key**.
4. Returns structured response to Client.



## 5. Strategic Constraints

* **Privacy:** Content is sent to *our* server momentarily for processing. We must guarantee **Statelessness** (No logging of user payloads).
* **Cost:** We host the *Logic* (CPU/Bandwidth), User pays for *Intelligence* (API Key).
* **Latency:** Network RTT is now a factor. UI must handle "Thinking..." states gracefully.