# PaperViz Native DSH Rebuild Matrix

**Phase 0 baseline — 2026-09-04.** This matrix turns the existing
`PAPERVIZ_DSH_PLUGINIZATION_PLAN.md` audit into implementation decisions for the
native-plugin rebuild. It preserves the PaperViz product, reader experience, and
design language while replacing web-only architecture incrementally. Mimir is
read-only reference evidence; PaperViz will not import it.

**Supersession — 2026-09-12:** every earlier `KEEP-SERVICE`, specialist-worker,
provider fallback, or “retain until DSH is proven” decision for AI/text
generation is void. DSH is the only permitted generator of Assistant and
translation text. Native may use bundled local non-AI PDF validation,
extraction, geometry, rasterization, layout reconstruction, assembly and
managed-asset persistence; it may not call or package a remote/specialist AI
service, legacy model proxy or fallback provider.

## Evidence and decision rules

- PaperViz routes and page composition are in `App.tsx`; the Reader composes
  `PDFViewer`, `ResizableSplitter`, `ReaderPanels`, and notes in `pages/Reader.tsx`.
- Browser data calls and the current REST/SSE contracts are in `lib/api.ts`;
  persistence is defined in `supabase/schema.sql` and migrations; specialist
  parsing/translation services are under `python_service/`, `pdf_service/`, and
  `translation_service/`.
- Mimir proves the native client lifecycle, `sidebar.footer.action` and
  `shell.overlay` slots (`packages/ui-mimir/src/client/index.ts`), a current
  session prompt handoff (`binding.session.prompt(..., 'queue')`), and host
  persistence via `ctx.storageDomain.open(...)` (`packages/mimir/src/index.ts`).
- Mimir does **not** prove a DSH user identity/profile API, a generic file
  picker, assistant response streaming/cancellation, citation-aware retrieval,
  or a general visualization/image API. Those use `TODO-CONFIRM`; no DSH API is
  inferred from its name alone.

`PORT` means move proven product/UI logic behind PaperViz-native adapters without
copying it. `REWRITE` means preserve the capability while replacing its web
boundary. `REPLACE` means substitute a proven DSH facility after its data and
migration contract is defined. `LOCAL-NON-AI` permits only bundled deterministic
PDF/data processing. `HISTORICAL-ONLY` means the legacy service remains source
evidence but is prohibited from the Native runtime. `REMOVE-INFRA` retires a
legacy boundary without authorizing a temporary fallback.

| Feature | Current Implementation | Product Requirement | DSH Existing Capability | New Architecture | Action |
|---|---|---|---|---|---|
| Landing | `pages/Landing.tsx` route in `App.tsx` | Keep product orientation and discovery | Native overlay and plugin-local view state are proven | Shared public `LandingView`, opened from the PaperViz shell when no library view is selected | PORT |
| Login/Register/Reset | Supabase browser client in `pages/Login.tsx`, `Register.tsx`, `ResetPassword.tsx`, and `pages/auth/UpdatePassword.tsx` | Authentication/recovery must remain functional | Current DSH session is an agent-session handoff, not user identity evidence | Keep a PaperViz auth adapter until an account identity and migration contract are proven | TODO-CONFIRM |
| Dashboard / Library | `pages/Dashboard.tsx`, REST calls in `lib/api.ts` | Papers, folders/projects, upload, recent library access | Slots/overlay and client-local store are proven | Extract a shared `LibraryView`; DSH store owns view/selection only | PORT |
| Project management | Dashboard plus `/api/projects` and Supabase `projects` | Create, organize, edit, delete projects | `storageDomain.open` is proven for a plugin-owned domain | `Project` domain and controller over PaperViz storage; migrate records only after a one-way plan | REWRITE |
| Paper upload | Dashboard upload flow, `/api/upload/file` and `/api/upload/sign` | Upload/import PDFs without feature loss | No generic DSH file-picker evidence | Native upload UI reuses validation and existing Paper upload contract first; add host import adapter only if proven | PORT |
| PDF Reader | `pages/Reader.tsx` and `components/reader/PDFViewer.tsx` | Preserve immersive left PDF pane in the three-pane reader | Native overlay/panel mount proven | Shared Reader core rendered in PaperViz native panel; retain `react-pdf` behavior | PORT |
| Page/zoom/navigation | `PDFViewer.tsx`, reader route params/state | Page movement, zoom, deep selection, reader reopen | Plugin-local store can hold non-business view state | Move reader navigation/page/zoom state into PaperViz reader controller without changing interaction model | PORT |
| Highlights | `PDFViewer.tsx`, `/api/highlights`, Supabase `highlights` | Create/list/delete page-anchored annotations | DSH storage domain proves persistence substrate, not schema/API | `Highlight` domain with PaperViz-owned schema and coordinate contract; migrate after Reader gate | REWRITE |
| Translation | `ReaderPanels.tsx`, Next translation routes, `translation_service/` (historical only) | Short-text and whole-PDF translation with status/cancel/history | DSH turn submission is proven in source; document orchestration remains unproven | DSH generates every translated string; local non-AI PDF handling reconstructs and stores the artifact | REWRITE + LOCAL-NON-AI |
| Bilingual reading | `BilingualPanel`/Reader sync state | Original/translation linkage and synchronized pages/paragraphs | Native React panel can retain local synchronization | Port panel and page-map contract into Reader core | PORT |
| AI Reading Assistant | `StudyAssistantPanel`, `/api/ai-assistant` SSE, chunks/context backend | Multi-turn paper Q&A, current-page/selection context, Markdown/formula, errors, cancel, cited references | DSH prompt/turn correlation exists in source; live queue/cancel proof remains gated | PaperContext builder plus DSH-session adapter only; no provider or legacy route fallback | REWRITE |
| AI conversation history | `StudyAssistantPanel`, `/api/ai-chat-sessions`, Supabase chat tables | Per-paper multi-turn history and reopen | DSH session selection is proven; durable PaperViz conversation ownership is not | Decide DSH-session mapping versus PaperViz conversation domain with an explicit retention/migration policy | TODO-CONFIRM |
| Visualization | Reader Vision construction placeholder; no working legacy generation contract | Preserve the construction presentation and workspace controls only | Native panel rendering is proven | Port the evidenced placeholder; any future generated text must use DSH and requires a new approved contract | PORT |
| Mermaid | Existing visualization UI/data path; local render is feasible | Editable flow/tree/meeting diagrams | No service needed for local Mermaid rendering | Port to a namespaced native client renderer; persist source with visualization record | PORT |
| Research illustration | No working old-Web illustration workflow was found | Not part of parity inventory | No DSH image-generation result contract proven | Do not implement under parity scope | HISTORICAL-ONLY |
| Notes | `InspirationNotesPanel`, `/api/notes`, Supabase `notes` | Rich editing and reliable persistence | DSH storage domain is proven | `Note` domain/controller; port Tiptap UI while replacing REST/Supabase ownership incrementally | REWRITE |
| Quote/citation notes | Reader/note quote actions and PDF selection context | Quote source, page/context, export/reference relationship | No citation storage schema proven | Extend Note domain with immutable quote anchor/page metadata | REWRITE |
| Reading History | Dashboard/reader access history and paper state | Recent reading, reopen position and interaction timeline | Plugin storage substrate proven | `ReadingSession`/history domain; store business history once in PaperViz storage | REWRITE |
| Paper metadata | Visible Dashboard editor plus broader non-UI API/tables | Parity UI edits title, authors and project only; broader fields are data contracts, not proven UI | Storage domain proven, but no complete PaperViz schema yet | `Paper` domain stores evidenced fields; do not invent status/sections/figures editor actions | REWRITE |
| PDF extraction | Legacy `pdf_service/` lifecycle (historical only) | Deterministic extraction/page mapping needed for context and PDF assembly | Bundled client/runtime libraries can provide local mechanics | Bundled local non-AI extraction only; OCR text generation requires DSH | LOCAL-NON-AI |
| ETL/chunking | Legacy task/chunk tables (historical only) | Local document chunks, page mapping and task status | Plugin storage is proven | Deterministic local chunking/index records; any generated summaries use DSH | LOCAL-NON-AI |
| Search/context retrieval | Current backend historically pulls paper chunks for AI context | Relevant, page-anchored paper context | DSH prompt handoff exists; retrieval API is not required | Local deterministic retrieval builds PaperContext; only DSH generates the answer | REWRITE + LOCAL-NON-AI |
| User/profile | Supabase Auth/profile endpoints and `profiles` | Profile identity and user-scoped data | No DSH identity/profile API proven | Auth/profile adapter remains until DSH account scope is proven | TODO-CONFIRM |
| Quota | Quota context, `/api/user/*`, backend quota and subscription tables | Preserve product entitlement hooks; do not silently remove limits | DSH agent use is not quota/account evidence | Separate capability policy from SaaS implementation; retain hooks while deciding ownership | TODO-CONFIRM |
| Notification | Dashboard/Reader calls to `/api/notifications` | User-visible task/status notices | Mimir has local controller notifications, not durable user notification API | PaperViz notification domain backed by its storage, with optional host toast adapter | REWRITE |
| Feedback | `components/FeedbackSettings.tsx`, `/api/feedback` | Submit and review user feedback | No host feedback domain proven | Keep UI but replace REST boundary with a PaperViz feedback adapter/storage policy | REWRITE |
| Storage | R2 for PDFs/artifacts; Supabase for relational state | Durable files and business records, one source of truth per record | Mimir proves host storage-domain open, not object-store migration semantics | DSH storage for PaperViz domain records; retain R2 or another object store for binaries until capacity/access semantics are validated | REPLACE |
| Cache | `lib/cache.ts` memory + `localStorage` SWR cache | Fast UI without competing business persistence | Plugin-local client state is proven | Reuse as an explicitly disposable non-authoritative cache beneath controller/domain SSoT | REUSE |
| Legacy Next AI/provider bridge | `backend/app/api/ai-assistant/route.ts`, `backend/lib/llm.ts`, provider config | Historical behavior reference only | DSH is the sole authorized generator | Never call as a Native fallback; retire after evidence retention | REMOVE-INFRA |

## Phase ordering implied by the matrix

1. Build native shell, root namespace, and shared Library/Reader UI ports.
2. Implement deterministic PDF extraction/chunking/layout/assembly locally;
   route every translated/generated string through DSH only.
3. Preserve legacy routes/services only as audit evidence while Native parity
   is validated; never invoke them as an AI fallback.
