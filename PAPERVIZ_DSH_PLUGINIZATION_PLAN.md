# PaperViz DSH Pluginization Plan

> Phase A — read-only architecture audit. This document is the only file added by
> this audit. It describes a migration design; it does not authorize or perform a
> migration. Evidence is from the two local repositories as inspected on 2026-09-04.
>
> Guiding rule: **Preserve First, Integrate Second, Refactor Last.** PaperViz is a
> peer DSH plugin to Mimir, not a Mimir feature.

## 1. Executive Summary

PaperViz can become a standalone DSH plugin without a backend rewrite. The
recommended target is **Option C, Hybrid Plugin**: a thin, independently built
`dsh-paperviz` package supplies the DSH sidebar entry, overlay/window lifecycle,
and a carefully isolated mount boundary; the existing PaperViz Vite React app,
Next.js API, Supabase identity, R2 storage, Redis/Celery workers, and Python
services remain PaperViz-owned.

The first implementation must prove only that a PaperViz container opens in DSH.
It must not import Mimir, alter the DSH host, replace PaperViz auth, or move
database/service logic. The important feasibility gates are not UI rewrites:

1. confirm the exact DSH surface that can host a full application (overlay versus
   a persistent window, and whether it supports an iframe or a second React root);
2. allow the DSH web origin in PaperViz API CORS and confirm Supabase redirect URLs;
3. prevent host/global CSS and PaperViz's runtime Tailwind CDN from colliding;
4. keep the existing hash-router and Supabase recovery callback working inside the
   selected mount model.

The current Mimir source proves `sidebar.footer.action`, `shell.overlay`, Cordis
client plugins, typed Remotes, locale, theme, sessions, and lifecycle cleanup. It
does **not** prove a generic iframe/WebView API, filesystem picker, host SSO, or
persistent plugin window. Those remain `TODO-CONFIRM`, not assumed capabilities.

## 2. PaperViz Product Boundary

PaperViz is a research-reading product: literature library/project management,
PDF reading, bilingual translation, AI paper dialogue, visual understanding,
notes, reading history, account/quotas and persistence. Mimir is a research-
production product: workspace, experiments, paper writing/compilation and agent
workflows. The intended topology is:

```text
DSH Host
├── Mimir plugin     — research production, experiments, writing
└── PaperViz plugin  — research reading, understanding, translation, visualization
```

Neither plugin may import the other's source, use the other's store, or become a
dependency of the other. Any later interoperability is protocol-level only.

The visual preservation baseline is `FRONTEND_DESIGN_RULES.md` (read in full):
“academic zen + modern craft + physical tactility”; warm-paper light palette,
serif/sans/handwriting typography, paper/noise/material cards, reader layout,
motion constraints and responsive desktop-first behavior. PaperViz must not
inherit Mimir CSS or be restyled into host-default UI.

## 3. Current PaperViz Repository Architecture

| Area | Actual location | Role |
|---|---|---|
| Vite frontend | repository root: `index.tsx`, `App.tsx`, `pages/`, `components/`, `contexts/`, `lib/`, `types/` | React 18 SPA |
| API backend | `backend/app/api/`, `backend/lib/`, `backend/middleware.ts` | Next.js 14 API at port 3001 |
| ETL service | `python_service/` | FastAPI + Celery paper ETL/parse proxy |
| Translation service | `translation_service/` | FastAPI + Celery + pdf2zh-next (AGPL-isolated) |
| PDF extraction service | `pdf_service/` | FastAPI + Celery + PyMuPDF (AGPL-isolated) |
| Database definition | `supabase/schema.sql`, `supabase/migrations/` | Supabase tables/migrations |
| Static/build assets | `public/`, `docs/`, Vite `dist/` (ignored) | user guide PDF; docs copied at build |
| Operations | `docker-compose*.yml`, `Dockerfile`, `nginx/`, `scripts/`, `.env.example` | local/production orchestration |

No `packages/` monorepo directory exists today. There is no standalone plugin
package, DSH manifest, DSH runtime dependency, or DSH host source in PaperViz.
The root frontend is a Vite application and `backend/` is a separate Next app.

## 4. Current PaperViz Frontend Architecture

### 4.1 Entry, navigation, state and resources

| File | Purpose | Dependencies | Runtime role |
|---|---|---|---|
| `index.tsx` | normalizes Supabase recovery callback into hash URL, creates React root | ReactDOM, `App` | browser entry |
| `App.tsx` | `HashRouter`, route table, scroll reset, quota provider/modal | react-router-dom, quota context | SPA composition root |
| `pages/Landing.tsx` | public product landing | router, Framer Motion | `/` |
| `pages/Login.tsx`, `Register.tsx`, `ResetPassword.tsx`, `pages/auth/UpdatePassword.tsx` | Supabase password lifecycle | Supabase client | auth routes |
| `pages/Dashboard.tsx` | library/projects, upload, profile, notifications, quotas | `lib/api`, cache, Supabase | authenticated workspace |
| `pages/Reader.tsx` | paper shell, three-column reader and account overlays | params/location, API/cache | reader route |
| `components/reader/PDFViewer.tsx` | react-pdf render, highlights, zoom/page state | react-pdf, API | reader left pane |
| `components/reader/ReaderPanels.tsx` | AI SSE chat, translation polling, bilingual/vision panels | params, API/fetch | reader workbench |
| `components/reader/InspirationNotesPanel.tsx` | Tiptap note lifecycle and quote/export UI | Tiptap, notes API | reader notes |
| `lib/api.ts` | JWT-bearing fetch client; upload, projects, papers, translation, notes, profile, quotas, ETL | Supabase, fetch | API boundary |
| `lib/supabase.ts`, `lib/env.ts` | Supabase client and public configuration | `@supabase/supabase-js` | auth/session config |
| `lib/cache.ts` | memory + `localStorage` stale-while-revalidate cache (`pviz_cache_`) | browser storage | client cache |
| `contexts/QuotaModalContext.tsx` | quota-modal state only | React Context | the only global state |
| `index.html`, `index.css` | Tailwind CDN config, CDN fonts/icons/KaTeX, global visual primitives | remote CSS/script resources | global styling |

There is no Redux/Zustand/global app store. Most state is page-local `useState`;
reader pane state, dialogs, upload progress, selected folders, profile UI and
notifications are local to `Dashboard.tsx`/`Reader.tsx`. This favors a mount-shell
approach: there is no large centralized state layer that must be translated to
DSH state.

The route-level API client derives `API_BASE` from `VITE_API_BASE_URL` (fallback
`http://localhost:3001`), gets a Supabase access token per protected request, and
uses direct fetch only for R2 signed-upload, Python ETL/parse calls and AI SSE.
It stores cache data locally and Supabase persists the auth session. Fonts,
Material Symbols, Tailwind CDN and KaTeX are external resources declared by
`index.html`; no local texture/image library exists beyond the guide PDF.

### 4.2 Frontend Route Inventory

| Current route | Function | URL/history dependency | DSH disposition |
|---|---|---|---|
| `/` | marketing/landing | hash URL only | `INTERNALIZE` for plugin; retain in web app |
| `/login` | PaperViz credentials | navigation and Supabase session | `KEEP` internally; may be first plugin view |
| `/register` | PaperViz account creation | navigation/email redirect | `KEEP` internally |
| `/reset-password` | reset request | application origin enters redirect URL | `ADAPT` redirect configuration |
| `/auth/update-password` | Supabase recovery completion | `index.tsx` rewrites pathname/hash | `ADAPT`; preserve callback contract |
| `/dashboard` | library/projects/upload | route transitions to reader | `KEEP` as primary plugin view |
| `/reader` | reader without explicit paper | reads location/empty fallback | `INTERNALIZE`/keep for compatibility |
| `/reader/:paperId` | paper reader/deep link | `useParams`, history state/title | `KEEP` as internal deep link |

`REMOVE` is deliberately not assigned to any current PaperViz feature. For the
plugin, top-level browser URLs become an implementation detail; pages remain
available through PaperViz's internal router.

## 5. Current Backend & Services Architecture

### 5.1 Next backend and persistence

`backend/` is a Next.js 14 app (scripts run on port 3001). Its API routes cover
projects, papers and metadata, upload signing/proxy upload, highlights, notes,
profile/avatar, notifications, feedback, user tier/usage/quota, AI chat sessions,
AI assistant, OCR callback, translation submission/status/cancel/callback and
expired-paper cleanup. `backend/middleware.ts` applies CORS and validates Supabase
Bearer JWTs (ES256 JWKS with HS256 compatibility), then forwards the authenticated
subject as `x-user-id`. Public exceptions are the OCR callback and metadata POST.

Backend routes use `createSupabaseAdmin()` (`backend/lib/supabase.ts`) for
service-role database work; ownership helpers reside in `backend/lib/auth.ts`.
R2 is used for PDFs, extracted/translated artifacts and feedback uploads;
Redis supports cache/rate limits and Celery uses Redis as broker/result backend.
Errors are generally route-local `NextResponse` errors; CORS is currently driven
by `ALLOWED_ORIGINS` or development/production defaults, so the DSH origin is a
required configuration adaptation.

Supabase provides independent PaperViz authentication/session persistence plus
profiles, projects, papers, notes, highlights, AI sessions/messages, translations,
quotas/user tiers, feedback and migration-managed supporting tables such as paper
metadata/chunks/extract tasks. The frontend directly owns the Supabase browser
client; the backend owns privileged operations. Only variable names, never values,
belong in future plugin config: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
`VITE_API_BASE_URL`, `VITE_PYTHON_SERVICE_URL`, `VITE_APP_URL`, backend Supabase/R2
variables, service URLs, callback/internal-token variables and AI provider variables.

### 5.2 Services and AI

| Service | Entry/endpoints | Responsibility and state | Plugin preservation |
|---|---|---|---|
| `python_service` | `main.py`: `/health`, `/api/etl/trigger`, `/api/etl/status/{task_id}`, `/parse_pdf` | FastAPI front door, Celery ETL task/pipeline; parse endpoint proxies toward PDF service; task state is external (Celery/Supabase) | `KEEP-AS-IS` |
| `translation_service` | `main.py`: `/health`, `/translate`, status, cancel, legacy parse | authenticated FastAPI/Celery queue; pdf2zh-next translates and writes R2/Supabase | `KEEP-AS-IS`; preserve AGPL isolation |
| `pdf_service` | `main.py`: `/health`, `/extract`, status, cancel | authenticated FastAPI/Celery PyMuPDF extraction; writes R2/Supabase | `KEEP-AS-IS`; preserve AGPL isolation |
| AI assistant | `backend/app/api/ai-assistant/route.ts`, `backend/lib/llm.ts` | backend builds paper context from chunks/full text, applies quotas/rate limit, calls OpenAI-compatible provider and returns SSE; messages are persisted | `KEEP-AS-IS` |

The reader's `StudyAssistantPanel` parses the existing SSE stream; translation
uses existing REST status polling. No DSH Remote is needed for these calls. A
notable existing boundary is direct browser-to-`python_service` ETL calls,
including `VITE_PYTHON_API_SECRET`; this must be security-reviewed before a
production plugin (a VITE value is client-visible). Do not move that remediation
into the first plugin patch.

## 6. Current Runtime Dependency Graph

```mermaid
flowchart LR
  U[Browser / PaperViz Vite SPA] -->|Supabase auth/session| S[Supabase Auth + DB]
  U -->|Bearer REST + SSE| B[PaperViz Next API]
  U -->|ETL / parse calls| PY[Python ETL Service]
  U -->|signed PUT| R2[Cloudflare R2 File Storage]
  B --> S
  B --> R2
  B -->|translation submit/status| TS[Translation Service]
  B -->|AI chat stream| AI[OpenAI-compatible AI Provider]
  PY -->|Celery| REDIS[Redis]
  PY --> PDF[PDF Extraction Service]
  TS -->|Celery| REDIS
  PDF -->|Celery| REDIS
  TS --> R2
  PDF --> R2
  TS --> S
  PDF --> S
```

| Classification | Components |
|---|---|
| A. must run with plugin client | PaperViz UI bundle, PaperViz config, existing browser auth/session |
| B. independent services | Next backend, Python/translation/PDF FastAPI services, Celery workers, Redis |
| C. retain unchanged | Supabase, R2, AI provider, schemas, existing service contracts |
| D. future host candidates only | DSH file-picker/workspace adapter; optional host notification/shortcut bridge |

## 7. Mimir Plugin Architecture Audit

Mimir is a valuable DSH implementation reference, not a PaperViz UI template.
Its source splits into `packages/mimir` (host plugin/domain) and
`packages/ui-mimir` (web client surface) in a pnpm workspace.

| Mimir evidence | What it proves |
|---|---|
| `packages/mimir/src/index.ts` | host `apply(ctx, config)`, injected host services, lifecycle `ctx.effect`, tools/commands, `ctx.webServer.register`, and `ctx.plugin(ResearchService, ...)` |
| `packages/mimir/src/service.ts` | `ResearchService extends TypertRemoteService`; decorated `@Remote` methods expose a typed host domain |
| `packages/ui-mimir/package.json` | DSH client declaration/injected packages; `platform: web`; React peer dependencies |
| `packages/ui-mimir/src/client/index.ts` | client `apply(ctx)`, mounts generated remote with `ctx.remote.$mount`, then a nested plugin after injection resolves |
| same file | registers `sidebar.footer.action` and `shell.overlay` via `ctx.slots.inject/register` |
| `client/store.ts` | DSH store shared by toggle and overlay (`open`, selected id, tab/fullscreen) |
| `client/controller.ts` | UI-facing observable controller around Remote calls, cached slices, errors/toasts/disposal |
| `client/ResearchPanel.tsx` | overlay UI consumes store/observable/injected verbs; it lazy-loads on open and cleans listener effects |
| `client/locales.ts`, theme calls | plugin-owned dictionaries plus host locale/theme observation/toggles |

Mimir's host uses its own workspace/storage domain, commands/tools and remote
service because those are Mimir features. PaperViz does not need these simply
because it is a plugin. In particular, Mimir has proved local HTTP route
registration and an application overlay; it has not proved that all DSH plugins
must have a host backend or a Remote.

## 8. DSH Generic Plugin Pattern

```mermaid
flowchart TD
  H[DSH Host / Cordis client runtime] --> PE[Plugin client entry: apply(ctx)]
  PE --> SL[Slots: sidebar.footer.action + shell.overlay]
  SL --> ST[Plugin-local shared store]
  SL --> UI[Plugin React UI]
  PE -. optional .-> RM[Remote namespace]
  RM -. optional .-> HS[Plugin host service]
  HS -. plugin-specific .-> EXT[Workspace / HTTP routes / external services]
```

Generic pattern proven by Mimir: declarative client dependencies, `apply`, slot
registration, local state, lifecycle effects, optional typed Remote and optional
host service. Mimir-specific: research wiki storage, 64-method research Remote,
LaTeX/agent tools, web routes and its nine-tab research workbench.

## 9. PaperViz → DSH Gap Analysis

| Dimension | PaperViz current | Mimir / DSH pattern | Required change | Risk |
|---|---|---|---|---|
| Entry/build | Vite root app | DSH client package + declared inject | add separate DSH package/build | medium |
| Routing | `HashRouter` | overlay state/store | preserve internal router initially | medium |
| Navigation | browser `navigate` | slot open/store | bridge only launcher/lifecycle | low |
| Sidebar/overlay | none | proven slots | register PaperViz ids | low |
| Lifecycle | React root only | `ctx.effect` cleanup | explicit mount/unmount | medium |
| State | local React + small context | DSH store for shell state | shell store only; do not port app state | low |
| Auth | independent Supabase | Mimir uses DSH sessions for agent prompts | retain PaperViz auth | medium |
| Theme/locale | own light system; no active dark/locale system | host services available | isolate PaperViz; host locale optional | medium |
| API/RPC | HTTP/SSE + Supabase | typed Remote | keep HTTP/SSE; Remote unnecessary P0 | low |
| Environment | Vite public env / backend env | packaged plugin config unknown | external runtime config bridge | high |
| Static assets | CDN fonts/Tailwind, Vite docs copy | bundled CSS modules | decide CSP/network-safe loading | high |
| PDF/upload | react-pdf/R2/API | Mimir has custom host upload routes | retain existing pipeline; host import later | medium |
| AI stream | backend SSE | Mimir Remote | preserve fetch/SSE | medium |
| Services | standalone Docker topology | host service optional | retain topology | low |
| CSS | global Tailwind CDN + `index.css` | CSS Modules in Mimir | isolate with iframe preferred | high |
| Packaging | npm/Vite app | pnpm DSH packages | independent package boundary | medium |
| Deployment | web origin + API CORS | host serves client bundles | configure origins/redirect URLs | high |

## 10. Pluginization Architecture Options

### 10.1 Native Plugin

Rewrite/refactor PaperViz components into DSH-native React surfaces, replace app
entry/routing with DSH state, and package styles/assets in the client bundle.
It offers deepest integration but forces routing, global styles, bootstrapping,
dependency version and lifecycle changes across a large existing app. It is the
highest regression/debugging cost and does not meet the preservation-first goal.

### 10.2 Embedded App

Make the DSH plugin only a launcher/container and run the current PaperViz web
app inside an iframe/WebView. This best preserves behavior and CSS isolation,
but needs DSH support confirmation, CSP/frame-ancestor configuration, focus/
shortcut handling and an intentional deep-link/auth callback strategy.

### 10.3 Hybrid

Use a DSH-native shell (sidebar, overlay/window, open/close, minimal persisted
shell state), but keep the current PaperViz SPA as the content application. Start
with an iframe if DSH supports it; if DSH cannot host it, use a dedicated
PaperViz React root only after packaging all PaperViz global resources under a
strict namespace. Existing PaperViz backend/services stay external.

## 11. Recommended Architecture

**Choose Hybrid, iframe-first.** It minimizes PaperViz changes, preserves every
full-stack contract and the visual system, gives DSH a genuine installed plugin
entry, and contains DSH coupling in a small shell. The fallback is a separately
bundled root, not a broad rewrite of PaperViz pages.

| Criterion | Native | Embedded | Hybrid recommendation |
|---|---:|---:|---:|
| PaperViz modification | high | very low | low |
| UI fidelity/CSS safety | medium | high | high |
| DSH integration | high | low | sufficient and extensible |
| backend disturbance | high | none | none |
| auth/routing risk | high | medium | medium, explicitly gated |
| long-term DSH coupling | high | low | low/modular |

The plugin does not need a PaperViz DSH Remote in P0–P4. Add one only for a
future host-specific capability that cannot remain a normal PaperViz HTTP call.

## 12. Proposed Runtime Architecture

```mermaid
flowchart TB
  D[DSH Host] --> M[Mimir plugin]
  D --> E[PaperViz DSH plugin entry]
  E --> T[Sidebar toggle + overlay/window shell]
  T --> P[Existing PaperViz SPA\niframe first; isolated root fallback]
  P --> A[Existing PaperViz API client + Supabase browser client]
  A --> B[PaperViz Next API]
  A --> S[Supabase Auth/DB]
  A --> R[R2]
  B --> X[Translation / PDF / Python services + Redis/Celery]
  B --> L[AI provider]
```

## 13. Proposed Repository Layout

Keep PaperViz as its own repository and add a sibling package only when
implementation begins. This preserves independent deployment of the existing
web product and avoids making Mimir or a DSH host repository the owner.

```text
paperviz/
├── App.tsx, pages/, components/, lib/          # existing web app, retained
├── backend/, python_service/, translation_service/, pdf_service/ # retained
└── packages/
    └── dsh-paperviz/
        ├── package.json                         # DSH client declaration
        ├── src/index.ts                         # no-op host half if required
        └── src/client/
            ├── index.ts                         # apply, slots, cleanup
            ├── store.ts                         # shell open/restore state
            ├── PaperVizToggle.tsx
            └── PaperVizShell.tsx                # iframe/root host boundary
```

This exact package arrangement and DSH dependencies are `TODO-CONFIRM` until
validated against the target DSH distribution/version; use Mimir's package
metadata as the reference template, not a copy-paste dependency list.

## 14. UI Mount Strategy

Register an id such as `paperviz` in Mimir-proven `sidebar.footer.action` and
`shell.overlay`. The toggle and shell share a tiny DSH store (`open`, perhaps
last internal route/paper id). On open, mount a single isolated PaperViz surface;
on close/unload, remove the iframe/root and listeners using `ctx.effect`.

Prefer an iframe with a dedicated PaperViz origin/base URL: it naturally isolates
Tailwind CDN runtime JIT, `index.css`, global resets, fonts, portals, selection,
scrollbars and z-index. It also avoids duplicate React context/version conflicts.
Use a mount-root fallback only after proving that iframe is unavailable and after
adding an explicit `#paperviz-plugin-root` namespace or Shadow DOM-compatible
asset/style strategy. Shadow DOM requires a separate proof because PaperViz's
runtime Tailwind CDN, portals and external fonts may not follow it correctly.

## 15. Routing Strategy

Retain `HashRouter` for the first plugin mount. The shell passes an initial hash
such as `#/dashboard` or `#/reader/<paperId>` to the embedded app; PaperViz keeps
`useNavigate`, `useParams`, `ScrollToTop` and all browser-history behavior.

This is the recommended hybrid form, rather than converting all pages to DSH
store state or immediately adopting `MemoryRouter`. Persist only an optional
last route/paper id in the shell so DSH reopen restores context. Browser refresh
still opens the ordinary PaperViz web app; DSH reopen restores the last internal
hash. Password-recovery redirects remain special: configure the PaperViz public
origin/redirect allow-list and preserve `index.tsx` callback normalization.

## 16. State Strategy

Separate concerns:

* DSH shell store: open/close, optional last route/paper id; analogous only to
  Mimir's `client/store.ts`.
* PaperViz React state: keep existing page-local state, quota context, cache and
  Supabase session untouched.
* Server state: keep Supabase/R2/Redis/Celery/service-owned state untouched.

Never mirror PaperViz's paper, notes, translations or auth state into a DSH
store in the first migration. That would create competing sources of truth.

## 17. Authentication Strategy

P0 recommendation: retain PaperViz authentication entirely. PaperViz's login,
registration, reset and Supabase `persistSession` stay inside its own origin;
API Bearer JWT validation remains unchanged. DSH identity must not be assumed
equivalent to a PaperViz user because Mimir's use of DSH sessions is for host
agent sessions, not evidence of a shared account system.

Future options are: (1) independent auth (recommended now), (2) an explicit,
consented DSH identity-to-PaperViz account mapping, or (3) a designed SSO flow.
Both later options require privacy/security design and DSH identity API evidence.

## 18. Backend Preservation Strategy

| Component | Decision | Why |
|---|---|---|
| Next API, Supabase schema/auth, R2 | `KEEP-AS-IS` | production contracts and ownership stay PaperViz-owned |
| Python/translation/PDF services, Celery, Redis | `KEEP-AS-IS` | independent operational/AGPL boundaries |
| CORS/API/app base configuration | `ADAPT-CONFIG` | DSH origin/container needs access |
| optional file import bridge | `PROXY-VIA-DSH` only later | add convenience without replacing existing upload |
| host backend migration | `FUTURE-MIGRATION` | no current need/evidence |
| any service/page/schema | `REMOVE` | none |

## 19. Style Isolation Strategy

Iframe isolation is the preferred first solution. It protects the host from
PaperViz's global Tailwind CDN generated CSS and protects PaperViz from host
reset/CSS variables. It preserves PaperViz fonts, paper-noise/material tokens,
viewport-like layout, modals and reader interaction.

If a shared document root becomes necessary, scope every PaperViz selector and
token beneath a dedicated root, eliminate global `html/body` assumptions, make
portals target that root, and establish a plugin z-index contract. Do not load
Mimir's CSS into PaperViz or automatically map DSH theme variables. Test font
collision, Tailwind CDN CSP compatibility, CSS resets, selection, scrollbars,
modal/focus layers, PDF annotation layers and fullscreen behavior explicitly.

## 20. Theme Strategy

PaperViz should remain its current own light design in P0–P4, including when
DSH is dark. This is preferable to a false host-theme adaptation: the audited
PaperViz dark system is not implemented (the design rules mark it TODO-CONFIRM).
The shell may observe host theme only to choose neutral container chrome; it must
not inject Mimir/host theme styles into the PaperViz document. A complete
PaperViz dark mode is a later PaperViz design project, not a plugin prerequisite.

## 21. File / PDF Strategy

Existing upload remains the authoritative path: PaperViz UI → authenticated Next
upload endpoint → R2 → paper record → parse/ETL/translation flow. The plugin MVP
must retain this path untouched.

Mimir proves its own host HTTP upload routes and workspace handling, but provides
no general DSH file-picker API evidence. Therefore “open a PDF from DSH workspace”
is P1 `TODO-CONFIRM`. If supported, implement it as an adapter that hands a
selected `File` to existing `uploadPaper`, preserving validation, quotas, R2 and
PaperViz persistence; it must coexist with browser drag/drop/upload rather than
replace it.

## 22. DSH Host Integration

| DSH capability | Mimir usage evidence | PaperViz potential | Phase |
|---|---|---|---|
| sidebar action | `ctx.slots` `sidebar.footer.action` | plugin launcher | P0 REQUIRED |
| overlay | `ctx.slots` `shell.overlay` | PaperViz shell | P0 REQUIRED |
| lifecycle effects | `ctx.effect` | deterministic mount/unmount | P0 REQUIRED |
| client store | `defineStore` | shell open/restore only | P0 REQUIRED |
| locale/theme | `ctx.locale`, `ctx.theme` | shell chrome only initially | P2 OPTIONAL |
| sessions | `ctx.sessions` | none for P0; do not conflate auth | NO |
| Remote | `ctx.remote.$mount` | only if later host capability needs it | P2 OPTIONAL |
| host web routes | Mimir `ctx.webServer` | not needed for current external backend | NO |
| filesystem/file picker | not generically proven | direct workspace import adapter | TODO-CONFIRM |
| notifications/commands/shortcuts | Mimir uses host-specific mechanisms | optional open/close/reader commands | P2 OPTIONAL |

## 23. Mimir ↔ PaperViz Future Interop

Create no source dependency. A future contract could define DSH-mediated events
or typed protocol messages such as `paperviz.openPaper`, `paperviz.createNote`
and `mimir.addBibliographyEntry`, each versioned and permissioned. The receiving
plugin validates identifiers and performs its own data access. Whether this uses
a DSH Remote, command/event bus or another host service is `TODO-CONFIRM`; Mimir
alone does not establish a generic cross-plugin event API.

## 24. Expected Change Map

| Scope | Expected action |
|---|---|
| Existing PaperViz `App.tsx`, routes, pages, UI, API client | P0: no changes; later only narrowly adapt mount/config if evidence requires it |
| Existing PaperViz backend/services/schema | no code/schema changes; deployment CORS/config only when connectivity is tested |
| New PaperViz plugin files | add `packages/dsh-paperviz` only during implementation |
| DSH host | no modification expected |
| Mimir | no modification; reference only |

## 25. Phased Migration Plan

1. **Phase 0 — Baseline.** Record clean/known-dirty git state, builds and core
   web flows; capture Dashboard/Reader screenshots; start API/services and check
   authenticated upload, reader, translation, AI, notes.
2. **Phase 1 — Plugin Skeleton.** Add only plugin package, client `apply`,
   sidebar slot, overlay slot, store and open/close shell.
3. **Phase 2 — UI Mount.** Mount the existing PaperViz app, first landing or
   dashboard, in the selected isolation model; no visual rewrite.
4. **Phase 3 — Routing/State.** Pass and restore internal dashboard/reader hash
   and `paperId`; test unmount/reopen and callback behavior.
5. **Phase 4 — Backend Connectivity.** Configure allowed origin/base URL;
   verify JWT, CORS, uploads, SSE, service polling and Supabase redirects.
6. **Phase 5 — File/DSH Integration.** Only if DSH file API is confirmed, add
   an adapter into existing PaperViz upload.
7. **Phase 6 — Plugin UX Polish.** Overlay size/fullscreen, focus, shortcut,
   host notification, style isolation and teardown testing.
8. **Phase 7 — Interop.** Define a small versioned Mimir/PaperViz protocol;
   never direct imports.

## 26. PaperViz Plugin MVP

The plugin MVP is a closed reading loop, not a feature deletion plan:

```text
DSH sidebar → Open PaperViz → PaperViz auth if needed → Dashboard/library
→ open paper → Reader → translation / AI assistant / notes → existing persistence
```

Landing can remain accessible but is not required as the first plugin landing.
Login/register/reset must remain available for unauthenticated users.
Visualization should remain reachable from the existing reader but can receive
dedicated DSH verification after the primary loop. The web application retains
all pages throughout.

## 27. Recommended First Implementation Patch

**Goal:** establish a DSH-recognized PaperViz entry that opens and closes an
empty PaperViz container (or an iframe pointing at a configurable PaperViz app
URL once DSH iframe support is confirmed). Do not mount/modify the existing app
code in the very first patch.

Planned additions only: `packages/dsh-paperviz/package.json`, host/client entry,
shell store, toggle and shell component, build configuration/tests matching the
confirmed DSH version. Expected scope is roughly 150–300 LOC plus configuration;
reuse only dependencies proven compatible with target DSH. Files to modify:
none in PaperViz, Mimir or DSH host for the skeleton. Verification: plugin loads,
sidebar toggle opens/closes one overlay, repeated lifecycle is leak-free, and all
existing PaperViz git diff remains unchanged.

## 28. Risks & Regression Points

| Risk | Mitigation/gate |
|---|---|
| Router/hash collision, deep links, reopen | retain hash router; pass/store internal hash; test reader id |
| CSS/Tailwind/font/reset collision | iframe first; shared-root only with isolation proof |
| portals/modal/z-index/fullscreen | mount boundary and explicit tests |
| auth/recovery redirect | preserve independent Supabase auth; configure redirect origin |
| API CORS/base URL | add DSH origin only via deployed configuration; test preflight/JWT |
| browser-visible Python secret | security review; do not expand exposure in plugin |
| localhost/service reachability | use deployment URLs/config, not host-local assumptions |
| SSE/PDF/file URL/CORS/upload | end-to-end tests in actual DSH origin |
| unmount/state leaks | `ctx.effect` cleanup, abort/poll teardown, duplicate-mount test |
| duplicate React/build mismatch | iframe avoids; fallback must pin/extern peer versions |
| CDN/CSP/offline fonts | test target DSH CSP; later bundle approved assets if required |
| responsive reader | retain PaperViz desktop requirement and overlay sizing |

## 29. Verification Checklist

- [ ] PaperViz is registered as a DSH plugin and is peer to Mimir.
- [ ] Neither PaperViz nor Mimir imports the other.
- [ ] Existing PaperViz web build and backend/service baseline remain healthy.
- [ ] Dashboard, Reader, translation, AI, notes, visualization/history remain in
      the PaperViz product; no page was removed.
- [ ] PaperViz visual rules/tokens/assets are preserved and host CSS does not leak.
- [ ] PaperViz Supabase auth, backend, services and schema remain independent.
- [ ] plugin mount/unmount/reopen has no duplicate React roots/listeners/polls.
- [ ] JWT, API CORS, R2 upload, PDF display, AI SSE and service polling work from
      the real DSH origin.
- [ ] Plugin builds and can be maintained independently.
- [ ] No secrets are committed or moved into browser-visible configuration.
- [ ] DSH host and Mimir source remain unmodified.

## 30. TODO-CONFIRM

1. Exact target DSH version/package registry and client bundle installation flow.
2. Whether `shell.overlay` can contain an iframe/WebView and its CSP/sandbox/
   sizing/fullscreen behavior.
3. The DSH production origin(s) to add to `ALLOWED_ORIGINS` and Supabase redirect
   allow-list; whether cookies/storage are partitioned in the embedded surface.
4. Whether DSH exposes a generic file picker/workspace API, notification API,
   command/shortcut API and cross-plugin event protocol.
5. How runtime config is injected into a DSH client bundle without exposing
   private values; the PaperViz public versus server-only variable split.
6. Whether DSH permits the PaperViz Tailwind/font CDN resources, or requires a
   later self-contained asset build.
7. Desired overlay/window persistence and the acceptable desktop minimum size for
   the existing three-column reader.
8. Any future PaperViz dark-mode decision remains a PaperViz design decision;
   it is not implied by DSH theme support.
