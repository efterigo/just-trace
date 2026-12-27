# Just Trace v1.0.0: Technical Design Document (TDD / SDD)

## 1. Document Control & Executive Overview

### 1.1 Document Metadata

| Field | Value |
| :--- | :--- |
| **Project Name** | Just Trace (`just-trace`) |
| **Document Type** | Technical Design Document / Software Design Description (IEEE 1016 aligned) |
| **Software Version** | `v1.0.0` |
| **Author** | `efterigo` |
| **Target Platform** | Windows Desktop (x64), Tauri v2 (`com.justtrace.app`) |
| **Runtime Stack** | Tauri v2 (Rust 2021) + React 19 + TypeScript 5.8 + Tailwind CSS v4 + Three.js + WebGL2 |
| **Release Status** | Release Candidate / Pre-Launch Locked (Unlocks `2026-12-26` at `00:00` local time) |
| **Document Date** | `2026-12-24` |
| **Automated Test Coverage** | 46 unit tests passing (29 Vitest + 17 Cargo) |

### 1.2 Executive Summary & Product Philosophy

**Just Trace** is a local-first Windows desktop application for daily life-logging, structured self-audit, and annual progress tracking. It is designed around four non-negotiable engineering invariants:

1. **100% Local-First Persistence:** All user configuration, annual cycle logs, daily traces, chat transcripts, AI audit summaries, and pasted image attachments are stored strictly as plain JSON and image files inside `%APPDATA%\com.justtrace.app`. There is no user account, no hosted backend, and zero telemetry.
2. **Strict Today-Only Anti-Backfill Integrity:** Progress mutations are allowed exclusively for the user's current local calendar date (`YYYY-MM-DD`). Past dates are locked read-only archives; future dates are non-interactive; crossing `00:00` local midnight automatically locks the finished day and shifts the active composer forward.
3. **Bring Your Own Key (BYOK) AI with Offline Parity:** Optional daily auditing, conversational `/chat` reflection, and annual recap synthesis route directly from the Rust backend to user-configured free-tier LLM providers (Gemini, Groq, or OpenRouter). Without an API key or network connectivity, every workflow degrades cleanly to deterministic local scoring and storage.
4. **Monochrome Atmospheric Craft:** The interface combines a pure monochrome (Dark and Light) Bento workspace, real-time WebGL2 Signed Distance Field (SDF) Liquid Glass optical refraction, a data-driven 3D spiral galaxy rendered in Three.js, pure SVG micro-visualizations, and full English / Bahasa Indonesia (`en` / `id`) localization.

### 1.3 High-Level Capability Matrix

| Domain | Capability | Implementation Boundary |
| :--- | :--- | :--- |
| **Daily Capture** | Free-form Markdown traces, `#tag` extraction, Highlight pins, `Ctrl+V` / file image attachments | `FloatingInputBar.tsx`, `commands.rs::add_trace`, `storage.rs::save_image_bytes` |
| **Conversational Flow** | `/chat` mode (10-message sliding window), customizable `/template` check-ins, `/audit` synthesis | `ChatStream.tsx`, `App.tsx`, `commands.rs`, `ai.rs` |
| **Temporal Views** | 365/366-day Heatmap, Overview micro-visualizations, accurate Month & 4x3 Year Calendar, searchable Traces feed | `OverviewCard.tsx`, `Heatmap.tsx`, `CalendarView.tsx`, `TracesView.tsx`, `cycleMath.ts` |
| **Annual Review** | 5-slide Annual Recap unlocked on final cycle day, AI/offline growth comparison, 2x (`2560x1360`) PNG export | `RecapView.tsx`, `exportPng.ts`, `commands.rs::generate_annual_recap`, `save_recap_png` |
| **Visual Engine** | 3D spiral galaxy driven by real cycle data, WebGL2 SDF Liquid Glass post-pass, Dark/Light monochrome tokens | `GalaxyCanvas.tsx`, `galaxyMath.ts`, `LiquidGlassLayer.tsx`, `glassRegistry.ts`, `index.css` |
| **Access & Release Gates** | Strict today-only lock, midnight auto-rollover, Pre-Launch Lock Gate until `2026-12-26`, one-time Birthday Unlock modal | `useMidnightClock.ts`, `launchLock.ts`, `BirthdayUnlockModal.tsx`, `storage.rs` |

---

## 2. System Architecture & Runtime Topology

### 2.1 Layered Architecture Diagram

```mermaid
flowchart TB
    subgraph UI["Presentation Layer (WebView2 / React 19 + TypeScript + Tailwind v4)"]
        App["App.tsx (State Orchestrator)"]
        Views["Views: OverviewCard · CalendarView · TracesView · RecapView · SettingsView"]
        Input["FloatingInputBar · ChatStream · DayDetailDrawer · Modals"]
        Visuals["GalaxyCanvas (Three.js) + LiquidGlassLayer (WebGL2 GLSL SDF)"]
        Clock["useMidnightClock + launchLock + i18n (en/id)"]
        App --> Views
        App --> Input
        App --> Visuals
        App --> Clock
    end

    subgraph Bridge["IPC Abstraction Layer (src/lib/ipc.ts)"]
        IPC{"__TAURI_INTERNALS__ present?"}
        TauriInvoke["@tauri-apps/api/core invoke()"]
        BrowserMock["Browser Preview Fallback (localStorage)"]
        IPC -->|Desktop Runtime| TauriInvoke
        IPC -->|Vite Dev / QA Browser| BrowserMock
    end

    subgraph Rust["Native Core (src-tauri/src/ · Rust 2021)"]
        Lib["lib.rs (Tauri Builder · StorageLock · 16 Handlers)"]
        Cmd["commands.rs (Validation · Today Guard · Launch Lock Gate)"]
        Store["storage.rs (Atomic JSON I/O · Cycle Math · Image Magic Bytes)"]
        AI["ai.rs (BYOK HTTP Client · Prompt Engine · Offline Fallback)"]
        Models["models.rs (Serde Domain Structs · Backward Compat)"]
        Lib --> Cmd
        Cmd --> Store
        Cmd --> AI
        Store --> Models
        AI --> Models
    end

    subgraph External["Local Storage & External BYOK Providers"]
        FS[("%APPDATA%\\com.justtrace.app\nconfig.json · cycles/*.json · attachments/")]
        LLM["External LLM APIs (HTTPS / rustls-tls)\nGemini · Groq · OpenRouter"]
    end

    App --> IPC
    TauriInvoke --> Lib
    Store --> FS
    AI --> LLM
```

### 2.2 Architectural Boundaries & Dependency Direction

Just Trace uses a **strictly layered desktop monolith** with an explicit IPC boundary:

- **Frontend (WebView2):** Owns rendering, transient UI interaction state, WebGL rendering (`GalaxyCanvas` and `LiquidGlassLayer`), calendar/analytics projection (`cycleMath.ts`), and localization (`i18n.ts`). It has zero direct filesystem or network access to AI providers (enforced by Tauri capabilities and CSP).
- **IPC Bridge (`src/lib/ipc.ts`):** Normalizes all 16 Tauri commands, wraps raw string rejections returned by `@tauri-apps/api/core` via `invokeTauri` and `extractErrorMessage`, and isolates the UI from transport mechanics.
- **Rust Native Core (`src-tauri/src/`):** Acts as the sole authority for persistence, serialization, mutex-protected concurrency (`StorageLock(Mutex<()>)`), date-boundary enforcement (`ensure_today`), pre-launch lock enforcement (`ensure_launch_unlocked`), image magic-byte validation, and outbound HTTPS AI calls (`reqwest` with `rustls-tls`).

### 2.3 Dual-Mode Runtime: Native Desktop vs. Browser Preview

`src/lib/ipc.ts` inspects `typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window` to choose between two execution paths:

| Aspect | Native Tauri Desktop Runtime | Browser Preview Fallback (`npm run dev`) |
| :--- | :--- | :--- |
| **Persistence** | Atomic JSON files & binary images in `%APPDATA%\com.justtrace.app` | `localStorage` keys (`just-trace-preview-config-v1`, `just-trace-preview-cycle-v1:*`, `just-trace-preview-img-v1:*`) |
| **AI Execution** | Live HTTPS requests via `reqwest` (`rustls-tls`) in `src-tauri/src/ai.rs` | Deterministic local offline fallback with explanatory notice when an API key is entered |
| **Guards** | Rust `ensure_today` + `ensure_launch_unlocked` | Mirrored `ensurePreviewToday` + `isDateLaunchLocked` |
| **PNG Export** | Writes binary PNG to user's Downloads folder (or `app_data_dir/exports`) | Triggers browser anchor download (`<a download>`) |
| **Purpose** | Production Windows `.exe` / `.msi` / NSIS app | Fast Vite HMR development and automated headless browser UI QA |

---

## 3. Repository & Module Map

### 3.1 Source Directory Tree

```text
JustTraceProject/
├── docs/
│   ├── TECHNICAL_DESIGN_DOCUMENT.md
│   └── Just-Trace-TDD-v1.0.0.pdf
├── public/
│   └── theme-init.js                   # Pre-paint data-theme initializer (CSP-safe)
├── src/
│   ├── App.tsx                         # Root state, tab shell, chat/template flows, modals
│   ├── index.css                       # Tailwind v4 + monochrome dark/light CSS tokens
│   ├── main.tsx                        # React 19 entry point
│   ├── vite-env.d.ts
│   ├── types/
│   │   └── schema.ts                   # Canonical frontend TypeScript domain interfaces
│   ├── hooks/
│   │   └── useMidnightClock.ts         # Midnight rollover watcher & launch countdown hook
│   ├── lib/
│   │   ├── cycleMath.ts                # Cycle bounds, heatmap cells, stats, visual metrics, calendar grid
│   │   ├── cycleMath.test.ts           # 15 Vitest unit tests
│   │   ├── exportPng.ts                # High-DPI (2x, 2560x1360) canvas heatmap PNG renderer
│   │   ├── galaxyMath.ts               # Deterministic 3D spiral starfield generator
│   │   ├── galaxyMath.test.ts          # 3 Vitest unit tests
│   │   ├── glassRegistry.ts            # Context & registry for WebGL2 Liquid Glass surfaces
│   │   ├── i18n.ts                     # Typed EN/ID dictionary & localized formatters
│   │   ├── i18n.test.ts                # 3 Vitest unit tests
│   │   ├── ipc.ts                      # Dual-mode Tauri IPC & browser preview client
│   │   ├── launchLock.ts               # LAUNCH_UNLOCK_DATE ('2026-12-26') & countdown math
│   │   ├── launchLock.test.ts          # 2 Vitest unit tests
│   │   ├── markdown.tsx                # Safe inline Markdown renderer (zero raw HTML injection)
│   │   ├── templateMath.ts             # Default EN/ID check-in templates & slash command filter
│   │   ├── templateMath.test.ts        # 6 Vitest unit tests
│   │   └── theme.ts                    # ThemeMode persistence & DOM attribute application
│   └── components/
│       ├── BirthdayUnlockModal.tsx     # One-time 2026-12-26 unlock welcome modal
│       ├── CalendarView.tsx            # Accurate Month & zero-scroll 4x3 Year calendar
│       ├── ChatStream.tsx              # Non-overlapping top-masked daily stream & interactive prompts
│       ├── DayDetailDrawer.tsx         # Slide-over inspector (editable today, read-only past)
│       ├── FloatingInputBar.tsx        # Liquid Glass capsule composer, slash menu, /chat pill, lock bar
│       ├── GalaxyCanvas.tsx            # Full-screen Three.js 3D spiral galaxy + burst shader
│       ├── Heatmap.tsx                 # 53-week commit-style monochrome heatmap grid
│       ├── Icons.tsx                   # Bespoke monochrome geometric SVG icons & 3x3 brand mark
│       ├── LiquidGlassLayer.tsx        # WebGL2 GLSL ES 3.00 SDF refraction overlay
│       ├── LiquidTabBar.tsx            # Spring-animated sliding Liquid Glass tab navigation
│       ├── OnboardingModal.tsx         # First-run handle setup modal
│       ├── OverviewCard.tsx            # 3x2 stat grid, SVG ring, 14d sparkline, heatmap, insights strip
│       ├── RecapView.tsx               # Locked countdown & 5-slide Annual Recap
│       ├── SettingsView.tsx            # Theme, Language, Profile/Cycle, BYOK AI, Template editor, Folder
│       ├── TopBar.tsx                  # Brand mark, greeting, cycle day, Theme & Hide/Show Panel controls
│       └── TracesView.tsx              # Searchable, filterable chronological trace feed & lightbox
└── src-tauri/
    ├── Cargo.toml                      # Rust dependencies (tauri 2, serde, chrono, uuid, base64, reqwest)
    ├── tauri.conf.json                 # Window config, CSP, icons, MSI & NSIS bundle targets
    ├── capabilities/
    │   └── default.json                # Minimal core:default permission scope
    └── src/
        ├── main.rs                     # Windows GUI subsystem entry point
        ├── lib.rs                      # Tauri Builder, StorageLock state, 16 command registrations
        ├── models.rs                   # Serde structs & enums with camelCase + legacy aliases
        ├── storage.rs                  # Atomic JSON I/O, cycle math, magic-byte image checks, lock gate
        ├── ai.rs                       # BYOK Gemini/Groq/OpenRouter client, prompt engine, offline fallback
        └── commands.rs                 # 16 Tauri IPC command handlers
```

### 3.2 Rust Backend Module Responsibilities

| Module | Primary Responsibility | Key Exports / Symbols |
| :--- | :--- | :--- |
| `src-tauri/src/main.rs` | Binary bootstrap with `windows_subsystem = "windows"` in release builds | `main()` -> `just_trace_lib::run()` |
| `src-tauri/src/lib.rs` | Registers `StorageLock` managed state and all 16 IPC handlers | `run()` |
| `src-tauri/src/models.rs` | Shared domain structs, enums, and IPC input/output payloads | `UserConfig`, `CycleData`, `DayRecord`, `TraceEntry`, `DailyAudit`, `ChatMessage`, `AnnualRecapCache`, `BootstrapPayload` |
| `src-tauri/src/storage.rs` | Local directory lifecycle, atomic file commits, cycle bounds, read-only multi-cycle year merge, image validation, and date/launch guards | `StorageLock`, `LAUNCH_UNLOCK_DATE`, `ensure_today`, `ensure_launch_unlocked`, `write_json_atomic`, `load_config`, `load_or_init_cycle`, `load_year_days`, `save_image_bytes` |
| `src-tauri/src/ai.rs` | Outbound HTTPS LLM requests, strict JSON schema parsing, em-dash scrubbing, key redaction, language enforcement, and offline audit/recap synthesis | `request_chat_reply`, `request_daily_audit`, `request_annual_recap`, `test_provider_connection`, `build_offline_audit`, `build_offline_recap` |
| `src-tauri/src/commands.rs` | Validates user inputs, acquires `StorageLock` around disk I/O (releasing before async HTTP calls), enforces guards, and executes domain mutations | 16 `#[tauri::command]` functions |

---

## 4. Data Architecture & Local-First Persistence

### 4.1 Canonical Domain Models (`models.rs` & `schema.ts`)

All Rust structs use `#[serde(rename_all = "camelCase")]` so serialized JSON matches `src/types/schema.ts` verbatim.

#### `UserConfig` (`config.json`)

| Field (JSON / TS) | Rust Field & Type | Default / Serde Rule | Description |
| :--- | :--- | :--- | :--- |
| `schemaVersion` | `schema_version: u32` | `1` (`default_schema_version`) | Schema version marker |
| `onboarded` | `onboarded: bool` | `false` | Controls display of `OnboardingModal` |
| `handle` | `handle: String` | `""` | User display name (1 to 40 chars on save) |
| `cycleStartMonth` | `cycle_start_month: u8` | `1` (`alias = "birthMonth"`) | Custom cycle start month (1 to 12; defaults to Jan) |
| `cycleStartDay` | `cycle_start_day: u8` | `1` (`alias = "birthDay"`) | Custom cycle start day (validated against leap year 2024) |
| `ai` | `ai: AiConfig` | `Gemini` / `""` / `"gemini-3.5-flash-lite"` | Local BYOK provider, trimmed API key, and model ID |
| `language` | `language: Option<String>` | `None` (`skip_serializing_if`) | UI & AI language override (`"en"` or `"id"`) |
| `birthdayUnlockSeen` | `birthday_unlock_seen: bool` | `false` (`#[serde(default)]`) | Tracks whether the one-time `2026-12-26` modal was dismissed |
| `templateQuestions` | `template_questions: Vec<TemplateQuestion>` | `[]` (`skip_serializing_if = "Vec::is_empty"`) | Up to 20 customizable `/template` questions (`choice` or `text`) |

#### `CycleData` (`cycles/<cycleId>.json`)

| Field (JSON / TS) | Rust Field & Type | Description |
| :--- | :--- | :--- |
| `schemaVersion` | `schema_version: u32` | Schema version (`1`) |
| `cycleId` | `cycle_id: String` | Deterministic `<startDate>_<endDate>` identifier (e.g., `2026-01-01_2026-12-31`) |
| `startDate` | `start_date: String` | Inclusive cycle start (`YYYY-MM-DD`) |
| `endDate` | `end_date: String` | Inclusive cycle end (day preceding next cycle start) |
| `cycleYear` | `cycle_year: u16` | Starting year (`alias = "yearLabel"` for legacy migration) |
| `days` | `days: HashMap<String, DayRecord>` | Sparse map keyed by `YYYY-MM-DD`; empty days are pruned on delete/reset |
| `recap` | `recap: Option<AnnualRecapCache>` | Cached AI or offline annual reflection (`growthComparison`, `personaTitle`, `closingNote`, `source`) |

#### `DayRecord`, `TraceEntry`, `DailyAudit` & `ChatMessage`

```typescript
interface DayRecord {
  date: string;                  // YYYY-MM-DD
  traces: TraceEntry[];          // Free-form logs (content, mood?, tags[], highlighted, attachments[])
  manualLevel?: 1 | 2 | 3;       // Manual heatmap override (ignored when audit is present)
  audit?: DailyAudit;            // { level, label, summary, tags, mood, source, provider?, createdAt, answers }
  chatMessages?: ChatMessage[];  // { id, role: 'user' | 'assistant', content, timestamp }
}
```

Supporting value objects:
- **`AttachmentRef`:** `{ id, relativePath, mimeType ('image/png' | 'image/jpeg' | 'image/webp'), width, height, createdAt }`.
- **`CheckInAnswers`:** Legacy 5-string fields (`accomplished`, `sleep`, `nutrition`, `highlightOrBlocker`, `overallVibe`, all `#[serde(default)]`) plus dynamic `responses?: TemplateAnswerPair[]` (`{ question, answer, score?: 1 | 2 | 3 }`).
- **`Mood` enum:** `'Focused' | 'Flow' | 'Chill' | 'Tired'`.
- **`AuditLabel` enum:** `'Low' | 'Medium' | 'Optimal'`.

### 4.2 Local Filesystem Layout (`%APPDATA%\com.justtrace.app`)

```text
%APPDATA%\com.justtrace.app\
├── config.json                              # UserConfig (profile, BYOK AI key, language, templates, unlock flag)
├── cycles\
│   └── 2026-01-01_2026-12-31.json           # CycleData for active tracking period (or custom cycle bounds)
└── attachments\
    └── 2026-12-26\
        └── <uuid-v4>.png                    # Validated PNG / JPEG / WEBP pasted or uploaded images
```

### 4.3 Atomic Write Pipeline, Concurrency & Backward Compatibility

1. **Atomic JSON Commits (`storage.rs::write_json_atomic`):**
   - Serializes with `serde_json::to_vec_pretty`.
   - Writes to `<target>.json.tmp` and calls `File::sync_all()` to flush OS buffers to disk.
   - On Windows (`cfg!(windows)`), removes the existing target only after the temp file is flushed, then executes `fs::rename(&tmp_path, path)`.
2. **Mutex Serialization (`StorageLock`):** All filesystem reads and writes acquire `StorageLock(Mutex<()>)`. Async commands (`run_daily_audit`, `send_chat_message`, `generate_annual_recap`) strictly **release the lock before awaiting network I/O**, then re-acquire it to persist results so the UI never blocks on HTTP latency.
3. **Cross-Cycle Calendar Merging (`load_year_days`):** When a user browses a calendar year that spans custom cycle boundaries (e.g., Dec 26 to Dec 25), `load_year_days` scans every valid `.json` in `cycles/`, ignores malformed files gracefully, and resolves duplicate date keys deterministically by higher `day_weight` (`traces.len() + chat_messages.len() + audit + manual_level`).
4. **Schema Backward Compatibility:** Every newly introduced field (`language`, `birthday_unlock_seen`, `template_questions`, `chat_messages`, `responses`) carries `#[serde(default)]`. Legacy fields from earlier prototypes (`birthMonth`, `birthDay`, `yearLabel`) are preserved via `#[serde(alias = "...")]`, ensuring zero data loss or config resets across upgrades.

---

## 5. IPC & API Contract Reference

All 16 commands are registered in `src-tauri/src/lib.rs` and consumed exclusively via `src/lib/ipc.ts`.

| # | Command Name | Parameters | Return Type | Launch Lock (`< 2026-12-26`) | Validation & Error Handling |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `get_local_today` | *(none)* | `string` (`YYYY-MM-DD`) | **Allowed** | Reads `Local::now().date_naive()` |
| 2 | `bootstrap` | *(none)* | `BootstrapPayload` | **Allowed** | Initializes directories, loads `config.json` & active cycle |
| 3 | `get_calendar_year` | `year: i32` | `Record<string, DayRecord>` | **Allowed** | Validates `1900 <= year <= 2200`; merges all cycles read-only |
| 4 | `save_config` | `config: UserConfig` | `BootstrapPayload` | **Allowed** | Validates handle (1 to 40 chars), month/day, template count (<= 20) & options; persists atomically |
| 5 | `add_trace` | `input: AddTraceInput` | `DayRecord` | **Blocked** | `ensure_today` + `ensure_launch_unlocked`; max 10,000 chars, max 8 normalized tags, verifies attachment prefix matches today |
| 6 | `update_trace` | `input: UpdateTraceInput` | `DayRecord` | **Blocked** | `ensure_today` + `ensure_launch_unlocked`; rejects empty content unless attachments exist |
| 7 | `delete_trace` | `date: string`, `traceId: string` | `DayRecord` | **Blocked** | `ensure_today` + `ensure_launch_unlocked`; deletes orphaned attachment files; prunes empty day record |
| 8 | `set_manual_level` | `date: string`, `level: u8 \| null` | `DayRecord` | **Blocked** | `ensure_today` + `ensure_launch_unlocked`; validates `1..=3` if present; prunes empty day record |
| 9 | `save_image_attachment` | `input: SaveImageInput` | `AttachmentRef` | **Blocked** | `ensure_today` + `ensure_launch_unlocked`; base64 decode, 10 MiB limit, PNG/JPEG/WEBP magic-byte verification |
| 10 | `read_image_data_url` | `relativePath: string` | `string` (Data URL) | **Allowed** | Strict path validation (no `..`, no leading `/`, exact `YYYY-MM-DD/<alnum>.<ext>`) |
| 11 | `run_daily_audit` | `input: RunDailyAuditInput` | `DailyAuditOutcome` | **Blocked** | `ensure_today` + `ensure_launch_unlocked`; requires at least one trace, chat note, or template answer; falls back to offline audit on AI error without losing data |
| 12 | `send_chat_message` | `input: SendChatMessageInput` | `SendChatOutcome` | **Blocked** | `ensure_today` + `ensure_launch_unlocked`; max 4,000 chars; persists user message **before** AI call so offline/API failures never drop input |
| 13 | `generate_annual_recap` | `cycleId: string`, `forceRefresh: bool` | `RecapOutcome` | **Blocked** | Validates `cycleId` format & active match + `ensure_launch_unlocked`; returns cached recap unless forced; falls back to offline recap on AI error |
| 14 | `test_ai_connection` | `input: AiConfig` | `string` (status) | **Allowed** | Trims live form inputs directly (no prior save required); returns exact HTTP status + redacted provider error or `reqwest` network/TLS detail |
| 15 | `save_recap_png` | `filename: string`, `dataBase64: string` | `SavePngOutcome` | **Allowed** | Validates safe `.png` filename, max 15 MiB, PNG 8-byte signature; writes to Downloads or `app_data_dir/exports` |
| 16 | `open_data_dir` | *(none)* | `void` | **Allowed** | Launches native OS file manager (`explorer` on Windows) targeting `app_data_dir` |

**IPC Error Normalization:** Because Tauri v2 `invoke()` rejects with raw `string` values rather than `Error` instances, `src/lib/ipc.ts` wraps every call in `invokeTauri<T>` using `extractErrorMessage(err, fallback)` so all UI catch blocks receive standard `Error` objects with full diagnostic messages.

---

## 6. Core Workflows & Business Logic

### 6.1 Daily Lifecycle & Slash-Command Sequence

```mermaid
sequenceDiagram
    actor User
    participant Bar as FloatingInputBar / ChatStream
    participant App as App.tsx
    participant IPC as ipc.ts -> commands.rs
    participant Store as storage.rs (%APPDATA%)
    participant AI as ai.rs (BYOK LLM)

    Note over User,Store: Flow A: Free-Form Trace (Normal Mode)
    User->>Bar: Type note + #tags (+ optional Ctrl+V image / Pin)
    Bar->>IPC: save_image_attachment() [if image] -> add_trace()
    IPC->>Store: ensure_today & ensure_launch_unlocked -> write_json_atomic
    Store-->>App: Updated DayRecord -> burst 3D galaxy stars

    Note over User,AI: Flow B: Conversational /chat Mode
    User->>Bar: Type /chat (or select from + menu)
    Bar->>App: Activate chatMode pill
    User->>Bar: Send message
    App->>IPC: send_chat_message(today, message)
    IPC->>Store: Persist user ChatMessage immediately
    alt BYOK API key configured
        IPC->>AI: request_chat_reply(10-msg window + 8 traces + language)
        AI-->>IPC: Concise 2-4 sentence reply
        IPC->>Store: Persist assistant ChatMessage
    else Offline or provider error
        IPC-->>App: Return day + inline warning (user message preserved)
    end

    Note over User,AI: Flow C: /template Check-in & /audit Synthesis
    User->>Bar: Type /template (interactive A/B/C & text prompts) or /audit
    App->>IPC: run_daily_audit(today, answers, inferredLevel)
    IPC->>Store: Snapshot traces + chatMessages + config.language
    alt BYOK API key configured
        IPC->>AI: request_daily_audit(template + traces + chat + language)
        AI-->>IPC: Strict JSON { level, label, summary, tags, mood }
    else Offline or provider error
        IPC->>AI: build_offline_audit(answers, traces, chat, language)
    end
    IPC->>Store: Save DailyAudit -> update today's heatmap cell
    Store-->>App: DailyAuditOutcome -> render audit card + burst galaxy
```

### 6.2 Strict Today-Only Rule & Midnight Auto-Lock

1. **Backend Enforcement (`storage.rs::ensure_today`):** Every write command compares the submitted `date` string against `Local::now().date_naive().format("%Y-%m-%d")`. Any mismatch (past or future) is rejected unconditionally before opening cycle files.
2. **Frontend Clock Watcher (`src/hooks/useMidnightClock.ts`):**
   - Schedules a precision one-shot `setTimeout` targeting local `00:00:01` (`msUntilNextLocalMidnight()`).
   - Runs a 30-second fallback `setInterval` plus `document` `visibilitychange` and `window` `focus` listeners to detect sleep/wake or clock transitions.
   - When `getLocalToday()` returns a new date, `App.tsx::handleMidnightRollover` re-runs `bootstrap()`, shifts the active composer to the new date, resets active chat flows, and displays a dismissible rollover notice.
3. **Read-Only Archive Semantics:** Past dates open `DayDetailDrawer` with a lock icon and zero mutation controls; future dates are dimmed and `disabled` in both `Heatmap` and `CalendarView`.

### 6.3 Pre-Launch Lock Gate & Birthday Unlock (`2026-12-26`)

| State | Condition (`localToday` vs. `2026-12-26`) | Behavior |
| :--- | :--- | :--- |
| **Pre-Launch Locked** | `localToday < "2026-12-26"` | **Allowed:** All 5 tabs (`Overview`, `Calendar`, `Traces`, `Recap`, `Settings`), Dark/Light toggle, EN/ID language switcher, API key + connection test, custom `/template` question editor, `Hide/Show Panel`, and read-only inspection.<br>**Blocked (UI + Rust + IPC):** Text input, slash commands (`/chat`, `/template`, `/audit`, `/pin`), global `/` shortcut, image paste/upload, manual level overrides (`Auto \| 1 \| 2 \| 3`), trace edit/pin/delete, and recap generation. A compact Liquid Glass countdown pill displays remaining days/hours/minutes above the disabled input capsule. |
| **Automatic Midnight Transition** | Clock crosses `2026-12-26 00:00` | `useMidnightClock` triggers `bootstrap()`, updating `payload.today` to `"2026-12-26"`. `isDateLaunchLocked` flips to `false` immediately with zero restart required. |
| **One-Time Birthday Unlock** | `!isLaunchLocked && !config.birthdayUnlockSeen` | Renders `BirthdayUnlockModal` displaying `"Happy birthday efter, aplikasi mu sudah resmi dibuka."` (ID) or `"Happy birthday efter, your app is officially unlocked."` (EN). Clicking `"Mulai Jejak"` / `"Start Tracing"` calls `save_config` with `birthdayUnlockSeen: true`. |
| **Permanent Unlocked State** | `localToday >= "2026-12-26" && config.birthdayUnlockSeen` | Full functionality unlocked permanently across all future dates (`2026-12-26`, `2027-01-01`, and beyond). Never re-locks. |

---

## 7. AI Audit & Summarization Pipeline

All AI orchestration lives in `src-tauri/src/ai.rs` using `reqwest::Client` configured with `rustls-tls` and a 25-second timeout (`REQUEST_TIMEOUT_SECS = 25`).

### 7.1 Supported BYOK Providers & Endpoints

| Provider (`AiProvider`) | Default Model ID | HTTP Endpoint | Auth Mechanism |
| :--- | :--- | :--- | :--- |
| `gemini` (default) | `gemini-3.5-flash-lite` | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | Query `?key=` + `x-goog-api-key` header (strips leading `models/` prefix automatically) |
| `groq` | `llama-3.3-70b-versatile` | `https://api.groq.com/openai/v1/chat/completions` | `Authorization: Bearer {apiKey}` |
| `openrouter` | `meta-llama/llama-3.3-70b-instruct:free` | `https://openrouter.ai/api/v1/chat/completions` | `Authorization: Bearer {apiKey}` + `HTTP-Referer` & `X-Title` headers |

### 7.2 Context Aggregation & Prompt Engineering

1. **Daily Audit (`request_daily_audit`):**
   - Aggregates three sources into one structured user prompt: (a) dynamic `/template` Q&A pairs (or legacy 5 check-in fields), (b) up to 15 free-form traces (truncated to 200 chars each with tags and `[pinned]` flag), and (c) up to 20 `/chat` messages (200 chars each, labeled `User`/`AI`).
   - Enforces strict JSON output (`responseMimeType: "application/json"` for Gemini; `response_format: { type: "json_object" }` for Groq/OpenRouter).
   - **Parsing & Sanitization (`parse_daily_audit_json`):** Extracts the outermost JSON object via `extract_json_object` (handling markdown code fences or stray prose), validates `level` in `1..=3`, maps deterministic `AuditLabel` (`Low`, `Medium`, `Optimal`), normalizes up to 6 `#tag` tokens, parses `Mood`, and runs `strip_em_dashes` (`\u{2014}` -> `", "`).
2. **Conversational `/chat` (`request_chat_reply`):**
   - Uses a calm, grounded 2-to-4-sentence reflective companion system prompt.
   - Appends up to 8 brief trace snippets (140 chars each) as context and transmits a **10-message sliding history window** (`history.len().saturating_sub(10)`) to keep BYOK latency and token cost low.
3. **Annual Recap (`request_annual_recap`):**
   - Splits sorted active cycle dates at the midpoint (`mid = dates.len() / 2`), sampling up to 18 dates from early-cycle and 18 from late-cycle (preferring `audit.summary`, falling back to first trace, then first user chat message).
   - Requests strict JSON `{ growthComparison, personaTitle, closingNote }`.

### 7.3 Language Synchronization & Offline Fallback

- **Language Sync (`is_indonesian(config.language)`):**
  - When `config.language == "id"`, every AI system prompt appends: *"Respond strictly in natural Indonesian (Bahasa Indonesia) for all summaries, tags/feedback, and chat replies, while keeping JSON keys strictly in English."* (with Daily Audit enum fields `label` and `mood` kept strictly in English for Rust deserialization).
  - When `config.language == "en"` (or unset), prompts instruct the model to match the user's input language, defaulting to English.
- **Graceful Offline Fallback:**
  - `build_offline_audit`: Computes `level` from priority order `manualLevel -> rounded average of scored template choice answers -> existingManual -> activityCount (traces + user chat messages)`. Builds a concise localized (`en` or `id`) summary prioritizing free-text template answers, traces, and appending the latest `/chat` note so no reflection is omitted.
  - `build_offline_recap`: Computes active days (including chat-only days), total traces, highlights, and top tag locally without network access.
- **Error Diagnostics & Key Redaction:** `format_http_error` and `format_reqwest_error` surface exact HTTP status codes and provider messages while passing every string through `redact_and_clean(..., api_key)` so the user's API key is replaced with `[REDACTED]` before reaching the UI.

---

## 8. Frontend Engineering, Visual Engine & Localization

### 8.1 Micro-Visualizations & Cycle Analytics (`cycleMath.ts` & `OverviewCard.tsx`)

All Overview analytics are pure, deterministic TypeScript functions verified by Vitest:

| Metric / Visual | Function | Formula & Behavior |
| :--- | :--- | :--- |
| **Consistency Ring** | `computeOverviewStats` + `ConsistencyRing` | `Math.round((activeDays / elapsedDays) * 100)`; displays `<1%` with a subtle 4% SVG arc sliver when `activeDays > 0` and rounded ratio is `0%`. Pure `40x40` SVG (`r=16`, `stroke-linecap="round"`). |
| **14-Day Sparkline** | `computeOverviewVisuals::spark14` + `TracesSparkline` | Exact rolling 14-day window (`addDays(today, -13)` through `today`) of daily trace counts. Rendered as a `78x28` SVG polyline with vertical monochrome gradient fill, endpoint dot, and per-day hover hit rects. |
| **Level Distribution** | `computeOverviewVisuals::levels` | Counts `level === 1`, `2`, and `3` days within the selected range (`Full Year`, `30d`, `7d`). Rendered as an 8px segmented pill bar using exact `--color-heat-1/2/3` tokens with counts and percentages. |
| **Weekday Rhythm** | `computeOverviewVisuals::weekdayAvg` | Mean daily intensity (`0.0` to `3.0`) per day-of-week across elapsed range cells. Renders 7 mini vertical bars ordered by the user's `[Sun \| Mon]` preference (`just-trace-week-start` synced via `just-trace-week-start-change` event), highlighting `peakWeekday`. |
| **Top Tag** | `computeOverviewStats::topTag` | Aggregates all `#tags` across traces in range; tie-breaks deterministically lexicographically. |

### 8.2 3D Living Galaxy & 2x PNG Export

- **Deterministic Starfield (`src/lib/galaxyMath.ts`):** Uses `mulberry32` seeded with FNV-1a `hashString(cycle.cycleId)` to generate reproducible star positions without flicker across re-renders:
  - 650 distant spherical background stars + dim central core dust (alive even on Day 1).
  - 3 logarithmic spiral arms (`ARM_COUNT = 3`, `MAX_RADIUS = 7.4`) populated proportionally by each active day's productivity level (`1` to `3`), trace count, and pulsing starburst nodes for pinned Highlights.
- **Three.js Renderer (`src/components/GalaxyCanvas.tsx`):** Full-screen fixed WebGL canvas with damped `OrbitControls` (clamped distance `4.5` to `22`, slow auto-rotation disabled under `prefers-reduced-motion`), custom radial glow `ShaderMaterial`, and a 72-particle outward burst shader triggered whenever a trace, chat message, or audit is saved. Switches live between `THREE.AdditiveBlending` on `#060607` (Dark) and `THREE.NormalBlending` on `#F5F5F7` (Light) without resetting camera orbit position.
- **2x PNG Export (`src/lib/exportPng.ts`):** Renders a crisp `2560x1360` (`1280x680` logical @ `scale = 2`) offscreen HTML5 Canvas card matching the active Monochrome Dark or Light palette, including the 3x3 geometric mark, cycle label, 6-stat strip, and full 53-week heatmap.

### 8.3 Monochrome Liquid Glass System & Theme Architecture

- **Pure Monochrome Tokens (`src/index.css`):** Semantic CSS custom properties under `:root[data-theme="dark"]` (`#060607` canvas, `#141417` tiles, `#FAFAFA` primary ink, `#18181B -> #3F3F46 -> #A1A1AA -> #FAFAFA` heat ramp) and `:root[data-theme="light"]` (`#F5F5F7` canvas, `#EBEBEF` tiles, `#09090B` primary ink, `#E4E4E7 -> #A1A1AA -> #52525B -> #09090B` heat ramp). Zero chromatic tints remain.
- **Zero-FOUC Initialization (`public/theme-init.js`):** Loaded as an external script in `index.html` (respecting `script-src 'self'` CSP) to apply `data-theme` and `colorScheme` from `localStorage` (`just-trace-theme`) before first paint.
- **WebGL2 GLSL Optical Refraction (`LiquidGlassLayer.tsx` & `glassRegistry.ts`):**
  - Components register DOM bounding rects via `useGlassSurface(id, kind, radius, order)` across 4 surface archetypes (`0`: Bento panel, `1`: Input capsule, `2`: Sliding tab lens in `LiquidTabBar`, `3`: Top-bar pills, up to `MAX_SHAPES = 8`).
  - Inside `GalaxyCanvas`'s `requestAnimationFrame` callback (`onAfterRender`), `LiquidGlassLayer` uploads the live Three.js framebuffer as `uBackdrop` (`sampler2D`) and executes a `#version 300 es` fragment shader computing exact `sdRoundedBox` Signed Distance Fields, central-difference surface normals, convex edge-bevel UV refraction, subtle rim chromatic dispersion, and Fresnel specular highlights.
  - Falls back cleanly to CSS translucent glass rules when WebGL2 is unavailable and maintains `pointer-events: none` so clicks pass unobstructed to controls and the galaxy canvas.

### 8.4 Internationalization & Keyboard Ergonomics

- **Typed i18n (`src/lib/i18n.ts`):** Complete `UiCopy` contract implemented for `en` and `id` across all tabs, greetings, tooltips, heatmap/calendar legends, Recap slides, Settings cards, chat system prompts, and launch lock states. Persisted in both `localStorage` (`just-trace-language`) and `config.json` (`language`).
- **Custom Template Preservation:** Switching UI language never overwrites saved custom `templateQuestions`. Clicking **Reset to default** in Settings loads the 4 default questions in the currently selected language (`getDefaultTemplateQuestions(language)`).
- **Global `/` Quick-Focus Shortcut (`FloatingInputBar.tsx`):** Capture-phase `window` `keydown` listener that ignores modifier keys and any active `<input>`, `<textarea>`, `<select>`, or `contentEditable` element. When pressed from neutral space (and not launch-locked), it calls `preventDefault()`, sets `/` if empty to open the slash-command menu immediately, defers focus via `setTimeout(..., 0)`, and guards against duplicate `//` insertion within a 120ms window.

---

## 9. Security, Privacy & Capabilities

### 9.1 Secret Isolation & Repository Hygiene

- **BYOK Key Storage:** API keys are stored solely in `%APPDATA%\com.justtrace.app\config.json` (outside the project repository). Zero keys are hardcoded or bundled into frontend assets.
- **UI & Error Hygiene:** The Settings API key field renders as `type="password"` with an explicit Show/Hide toggle, `autoComplete="off"`, and `spellCheck={false}`. Rust error formatting explicitly strips the configured API key string from all HTTP and `reqwest` error messages before returning them over IPC.
- **`.gitignore` Hygiene:** Excludes `node_modules/`, `dist/`, `src-tauri/target/`, `*.local`, and `.DS_Store`.

### 9.2 Tauri Capabilities, CSP & Input Validation

- **Least-Privilege Capabilities (`src-tauri/capabilities/default.json`):** Grants only `"core:default"` to the `"main"` window. Raw filesystem (`fs`) and shell plugins are withheld; every disk and OS action passes through audited Rust commands.
- **Strict Content Security Policy (`src-tauri/tauri.conf.json`):**
  ```text
  default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'
  ```
  Prevents inline script injection (`script-src 'self'`) and blocks frontend code from making direct outbound network calls (`connect-src 'self'`), guaranteeing all external AI traffic funnels through Rust.
- **Filesystem & Media Hardening:**
  - `validate_relative_attachment_path` rejects `..`, backslashes, absolute paths, and non-matching extensions; `add_trace` verifies attachments belong to today's folder (`YYYY-MM-DD/`).
  - `save_image_bytes` enforces a 10 MiB ceiling and verifies binary magic headers for PNG (`89 50 4E 47 0D 0A 1A 0A`), JPEG (`FF D8 FF`), and WEBP (`RIFF....WEBP`).
  - `validate_png_filename` restricts Recap exports to safe ASCII filenames ending in `.png` (max 15 MiB + PNG header verification).

### 9.3 Zero-Telemetry Guarantee & Threat Model Notes

- **Zero Telemetry:** No analytics SDKs, crash reporters, auto-update beacons, or external font CDNs exist anywhere in the bundle. Outbound network calls occur exclusively when the user explicitly triggers `/chat`, `/audit`, `Generate AI comparison`, or `Test connection` with a configured BYOK key.
- **Local Clock Trust Boundary:** Both the midnight anti-backfill lock and the `2026-12-26` pre-launch gate rely on the host operating system's local clock (`chrono::Local::now()` / JS `Date`). Because Just Trace is an offline, local-first single-user desktop app without a remote time authority, a user with administrative OS privileges can manually alter their system clock or edit local JSON files. The lock gates serve as an intentional behavioral discipline and release-ceremony guardrail rather than DRM against a hostile local administrator.

---

## 10. Testing, Verification & Build Pipeline

### 10.1 Automated Test Suite Inventory (46 Tests Passing)

| Suite / File | Runner | Tests | Verified Scope |
| :--- | :--- | :---: | :--- |
| `src/lib/cycleMath.test.ts` | Vitest | 15 | Calendar-year & custom cycle bounds, leap-year 366-day math, Feb 29 clamping, month grids, weekday order, tag extraction, 7d/30d/year stats, 14-day sparkline, level distribution, weekday rhythm |
| `src/lib/templateMath.test.ts` | Vitest | 6 | Default template resolution, custom question sanitization, slash-command filtering (`/chat`, `/template`, `/audit`, `/pin`), offline score averaging |
| `src/lib/galaxyMath.test.ts` | Vitest | 3 | Empty Day 1 starfield baseline, star & pulsar density scaling on populated cycles, pure monochrome luminance parity in Dark vs. Light mode |
| `src/lib/i18n.test.ts` | Vitest | 3 | Language normalization, EN/ID copy & greeting accuracy, localized default templates preserving custom saved questions |
| `src/lib/launchLock.test.ts` | Vitest | 2 | Pre-launch lock on `2026-12-24`/`2026-12-25`, permanent unlock on `2026-12-26`/`2027-01-01`/`2030`, non-negative countdown math |
| `src-tauri/src/ai.rs` (`ai::tests`) | Cargo | 8 | JSON extraction from markdown fences/prose, strict audit schema parsing + em-dash stripping, offline audit (answers, dynamic responses, traces-only, chat-only EN & ID), Gemini `models/` prefix normalization, HTTP error formatting + API key redaction |
| `src-tauri/src/storage.rs` (`storage::tests`) | Cargo | 9 | Cycle bounds & leap years, Feb 29 clamping, `ensure_today` past/future rejection, strict attachment path validation, atomic JSON roundtrip + legacy config/cycle compatibility, cross-cycle year merging, image magic-byte verification, `launch_lock_date_boundaries_and_config_compat` (`birthdayUnlockSeen` omission) |

### 10.2 Developer Setup & Verification Commands

**Prerequisites (Windows x64):** Node.js 20+, Rust stable toolchain (`rustup` / `cargo`), Microsoft Visual Studio C++ Build Tools, and WebView2 Runtime (pre-installed on Windows 10/11).

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run all frontend unit tests (29 Vitest tests)
npm test

# 3. Type-check TypeScript and run Vite production build
npm run build

# 4. Run all Rust backend unit tests (17 Cargo tests)
cargo test --manifest-path src-tauri/Cargo.toml

# 5. Start interactive desktop development mode
npm run tauri dev

# 6. Build optimized Windows release binary + MSI & NSIS installers
npm run tauri build
```

**Release Artifacts Generated by `npm run tauri build`:**
- Standalone executable: `src-tauri/target/release/just-trace.exe`
- Windows MSI installer: `src-tauri/target/release/bundle/msi/Just Trace_1.0.0_x64_en-US.msi` (~4.41 MiB)
- NSIS setup installer: `src-tauri/target/release/bundle/nsis/Just Trace_1.0.0_x64-setup.exe` (~3.14 MiB)

---

## 11. Architecture Decision Records (ADRs)

### Summary Table

| ID | Title | Status | Primary Driver |
| :--- | :--- | :--- | :--- |
| **ADR-001** | Tauri v2 + Rust over Electron | Accepted | Small installer footprint (~3 to 4 MiB), native memory efficiency, strong capability isolation |
| **ADR-002** | Atomic Local JSON Files over SQLite or Cloud DB | Accepted | Human-readable, portable user ownership with zero migration runtime overhead |
| **ADR-003** | BYOK Free-Tier AI via Rust over Hosted Backend | Accepted | Zero server operating cost, zero telemetry, private secret handling |
| **ADR-004** | Dual-Side Local-Clock Pre-Launch Gate (`2026-12-26`) | Accepted | Seamless offline birthday unlock ceremony without server dependency |

---

### ADR-001: Tauri v2 + Rust over Electron
- **Status:** Accepted
- **Context:** Just Trace runs daily as a lightweight personal companion on Windows. Shipping a bundled Chromium + Node.js runtime via Electron typically produces 120 to 200 MiB installers and 150+ MiB idle RAM usage.
- **Decision:** Build on Tauri v2 using the OS-native WebView2 runtime paired with a compiled Rust backend (`just_trace_lib`).
- **Consequences:**
  - *Gained:* 3.14 MiB NSIS / 4.41 MiB MSI installers, low idle memory footprint, compile-time type safety for filesystem and HTTP handling, and minimal `"core:default"` capability sandboxing.
  - *Trade-offs:* Requires Rust toolchain for building and relies on Windows WebView2 WebGL2 support (mitigated by CSS fallback styling in `LiquidGlassLayer.tsx` and error fallback in `GalaxyCanvas.tsx`).

### ADR-002: Atomic Local JSON Files over SQLite or Cloud Database
- **Status:** Accepted
- **Context:** Personal journals span years and users value direct inspectability, backup simplicity, and permanent ownership without vendor lock-in. Each annual cycle contains at most 366 day records.
- **Decision:** Store configuration in `config.json` and each annual cycle in `cycles/<cycleId>.json` using `write_json_atomic` (temp file + `sync_all` + rename) serialized by `StorageLock`.
- **Consequences:**
  - *Gained:* Zero database migrations, instant user backup/export by opening `%APPDATA%\com.justtrace.app`, easy diffing/recovery, and trivial backward compatibility via Serde `#[serde(default)]` and field aliases.
  - *Trade-offs:* Not suited for multi-user concurrency or millions of rows; cross-year calendar queries scan all cycle JSON files in `cycles/` (fast for decades of personal logs, but O(years)).

### ADR-003: BYOK Free-Tier AI Routed via Rust over Hosted Backend
- **Status:** Accepted
- **Context:** Daily reflection audits and `/chat` benefit from LLM synthesis, yet operating a hosted API proxy introduces server costs, rate-limit abuse risk, and privacy concerns over transmitting personal journals through third-party infrastructure.
- **Decision:** Route optional AI calls directly from `src-tauri/src/ai.rs` using user-supplied keys for free-tier providers (Gemini, Groq, OpenRouter) stored locally in `config.json`, paired with complete deterministic offline fallbacks.
- **Consequences:**
  - *Gained:* Zero infrastructure cost, strict privacy (entries go only between the user's device and their chosen model provider), 100% offline usability without a key, and strict frontend CSP (`connect-src 'self'`).
  - *Trade-offs:* Users must obtain and paste their own API key to enable AI scoring, and provider API/model changes require updating default model IDs in Settings or app updates.

### ADR-004: Dual-Side Local-Clock Pre-Launch Gate for `2026-12-26`
- **Status:** Accepted
- **Context:** Just Trace v1.0.0 is prepared ahead of its `2026-12-26` personal launch date. Users should be able to open the app, customize appearance, language, BYOK API keys, and `/template` questions beforehand, without logging premature progress entries prior to launch midnight.
- **Decision:** Enforce `localDate < "2026-12-26"` in both frontend UI (`launchLock.ts`, `useMidnightClock.ts`) and Rust/IPC write commands (`ensure_launch_unlocked`), transitioning automatically at local midnight to display a one-time `BirthdayUnlockModal` persisted via `config.birthdayUnlockSeen`.
- **Consequences:**
  - *Gained:* Works 100% offline with zero external time-server calls, prevents accidental pre-launch data mutations across both UI and IPC layers, and never re-locks on any date `>= 2026-12-26`.
  - *Trade-offs:* Trusts the local OS clock (an intentional boundary consistent with a local-first single-user application).
