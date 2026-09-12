# PaperViz DSH Native Rebuild Worklog

## 2026-09-04 — Phase 0: Baseline and migration matrix

**Goal**

Establish a non-destructive baseline for the PaperViz Native DSH Plugin Rebuild,
record existing behavior and build health, and create the required migration
matrix. Mimir is strictly read-only.

**Changes**

- Added `PAPERVIZ_NATIVE_REBUILD_MATRIX.md`. It maps every required product
  capability to a controlled native-plugin action based on the existing PaperViz
  audit and current Mimir source.
- Added this append-only worklog.
- No PaperViz product/plugin source, backend, schema, or service was changed.
- No file in `/Users/Zhuanz/Desktop/dsh-Mimir-Academic-research` was changed.

**Change inventory**

- Added: `PAPERVIZ_NATIVE_REBUILD_MATRIX.md`,
  `PAPERVIZ_DSH_REBUILD_WORKLOG.md`.
- Modified: none.
- Removed: none.

**Files**

- Added: `PAPERVIZ_NATIVE_REBUILD_MATRIX.md`
- Added: `PAPERVIZ_DSH_REBUILD_WORKLOG.md`
- Pre-existing/untracked PaperViz files preserved: `FRONTEND_DESIGN_RULES.md`,
  `PAPERVIZ_DSH_PLUGINIZATION_PLAN.md`.
- Pre-existing Mimir changes preserved: modified
  `build/client-preset/tsdown.client.ts` and
  `packages/ui-mimir/src/client/ResearchPanel.module.css`; untracked `.research/`
  and `PAPERVIZ_MIMIR_LIGHT_UI_INTEGRATION_PLAN.md`.

**Baseline repository state**

- PaperViz branch: `main`; HEAD: `cef250393fe7d279616619de369e999d0027f5d7`
  (`refactor: simplify Dockerfile and use China mirror for Python packages`).
  Before Phase 0 documentation additions, `git status --short` showed only the
  two preserved untracked files above and no tracked diff.
- Mimir branch: `main`; HEAD: `77758ca689d2336df02f4cc90a1ef0b947d435ee`
  (`Merge pull request #132 from hkwuks/fix/ssh-job-restart-recovery`). The
  modified and untracked paths listed above already existed and were not edited.

**Current behavior evidence**

- The Dashboard, Reader, AI, Translation, and Notes statements in this section
  are **source-derived evidence only**. Phase 0 did not runtime-exercise those
  flows, so they are not behavioral test results.
- `App.tsx` source provides landing, auth/recovery, dashboard, and reader routes via
  `HashRouter`.
- `pages/Dashboard.tsx` and `lib/api.ts` source define the library, projects, uploads,
  profile, notifications, quota, and feedback flows.
- `pages/Reader.tsx` source composes `PDFViewer`, `ResizableSplitter`, bilingual,
  assistant, visualization, and notes panels; it synchronizes reader state.
- `components/reader/ReaderPanels.tsx` source contains persistent chat sessions, ETL status
  polling, translation flows, and reader-side panels. `InspirationNotesPanel`
  contains rich notes/quote behavior.
- Backend API routes and Supabase schema/migrations source cover projects, papers,
  highlights, notes, metadata/chunks, profiles, notifications, quotas,
  feedback, AI history, and translation; the existing audit establishes the
  R2/Redis/Celery and FastAPI specialist-service boundaries.
- Mimir source proves native DSH slot registration/lifecycle, session prompt
  queueing, and `storageDomain.open`; it does not prove DSH account identity,
  assistant streaming/cancellation/citations, generic file selection, or image
  generation. These are explicit gates in the matrix.

**Verification**

- Dependencies were already present at `paperviz/node_modules`,
  `paperviz/backend/node_modules`, and Mimir `node_modules`; no dependency
  install was run.
- PaperViz command: `npm run build` — **PASS**. Vite built successfully in
  2.48s. It emitted the existing advisory that `NODE_ENV=production` in `.env`
  is unsupported and a >500 kB chunk warning; neither stopped the build.
- PaperViz command: `./node_modules/.bin/tsc --noEmit` — **FAIL**. It ran after
  the successful Vite build in the same shell and exited 134 with Node/V8
  `Ineffective mark-compacts near heap limit` at approximately 4 GiB. This is a
  baseline resource failure, not a reported TypeScript diagnostic. There is no
  root `typecheck` script in `package.json`.
- PaperViz increased-heap attempt:
  `NODE_OPTIONS=--max-old-space-size=8192 ./node_modules/.bin/tsc --noEmit` —
  **INCONCLUSIVE / NOT PASS**. A 180-second bounded wrapper was used because
  `timeout` is unavailable on this host. The compiler produced no TypeScript
  diagnostics while observed; it reached approximately 3.89 GiB RSS at 1m45s.
  The first wrapper invocation did not return a reliable compiler exit status
  to the command runner. A second controlled invocation was explicitly stopped
  after about 32 seconds at the request to stop long checks, while its Node
  process was about 4.49 GiB RSS. It likewise produced no diagnostics or
  successful exit. All remaining wrapper/compiler processes were terminated.
  Consequently this is not successful typecheck evidence and does not clear
  the original OOM gate.
- Mimir command: `pnpm run typecheck` — **PASS**.
- Mimir command: `pnpm run build` — **PASS**. It built `dsh-mimir` and
  `dsh-client-ui-mimir`; tsdown emitted only its dependency-bundling hint.
- `git diff --check` in PaperViz — **PASS** after Phase 0 additions.

**Problems / gates**

1. **Phase 0 gate: BLOCKED.** PaperViz root TypeScript checking exhausted the
   default Node heap, and the 8 GiB retry did not yield a reliable successful
   exit status. A full, bounded, reproducible typecheck must complete
   successfully (or produce actionable diagnostics that are resolved) before
   this gate can pass.
2. DSH identity, complete AI streaming/history/cancel/citation contracts,
   generic file import, and result-producing visualization APIs lack current
   source proof. They must remain `TODO-CONFIRM`; Phase 1 must use only proven
   slots, lifecycle, store, and branded shell APIs.
3. Existing PaperViz global Tailwind/CDN styles must be replaced with a scoped
   native design system before porting shared UI. The authoritative design rules
   remain `FRONTEND_DESIGN_RULES.md`.

**Next**

**Phase 1 is not authorized.** Do not create PaperViz-owned host/client DSH
packages, a native shell, or any other plugin source while the Phase 0 gate is
blocked. Once the typecheck gate is cleared, Phase 1 must use the Mimir-proven
plugin manifest, sidebar/overlay slots, lifecycle, and minimal store; it must
not use an iframe, import Mimir, change Mimir, or migrate Reader/backend
behavior before the applicable later gates pass.

## 2026-09-04 — Phase 0.5: TypeScript validation gate resolution

**Goal**

Determine the supported TypeScript validation contract for the existing
PaperViz repository without changing product source or Mimir, and replace the
previous resource-only root-check result with bounded, reproducible evidence.

**Evidence and official validation contract**

- Root `package.json` defines `build` as `vite build`; it defines no `typecheck`,
  `lint`, or test script. The root Docker/deployment scripts and repository
  documentation likewise do not invoke a bare root `tsc --noEmit`. Therefore
  `./node_modules/.bin/tsc --noEmit` at repository root is **AD-HOC
  VALIDATION**, not a project-defined root gate.
- `backend/package.json` defines `typecheck` as `tsc --noEmit`, `lint` as
  `next lint`, and `build` as `next build`. `backend/tsconfig.json` is the
  separate Next.js boundary and explicitly includes its sources plus
  `.next/types/**/*.ts`.
- No additional TypeScript package, project-reference configuration, or GitHub
  Actions/CI workflow was found. The documented/deployment build commands are
  root `npm run build` and `cd backend && npm run build`.

**Root TypeScript scope diagnosis**

- Expected root scope: the Vite React application (`App.tsx`, `index.tsx`,
  components, contexts, lib, pages, and types), with `vite.config.ts` as the
  root build configuration.
- Actual scope from `./node_modules/.bin/tsc --showConfig`: 2,375 discovered
  files. The root `tsconfig.json` has neither `files`, `include`, `exclude`,
  `extends`, nor `references`, and enables `allowJs`; TypeScript therefore
  applies its default discovery across the repository.
- Unexpected scope includes the independent Next.js backend and both
  `python_service/venv` and `translation_service/venv`. Each virtual
  environment contributes 1,135 TS/TSX/JS files, principally vendored Gradio
  frontend assets. The `showConfig` file list begins with `backend/*` and ends
  with files under `translation_service/venv/.../site-packages`.
- Likely OOM cause: construction of one mixed, 2,375-file JavaScript/
  TypeScript program spanning two application boundaries and vendored Python
  virtual-environment frontend assets. It is not evidence that the Vite
  frontend alone needs more heap.

**Bounded checks**

- `./node_modules/.bin/tsc --showConfig` — **PASS** (low-cost configuration
  inspection only; no program typecheck).
- Temporary, untracked `.paperviz-phase05-frontend-tsconfig.json` was created
  only for this phase, extended the root compiler options, explicitly included
  the 37 Vite frontend files, and excluded `backend`, build outputs,
  `node_modules`, and the PDF/Python/translation service trees. It was removed
  immediately after the check and was never added to git.
- `./node_modules/.bin/tsc -p .paperviz-phase05-frontend-tsconfig.json --noEmit`
  under a 120-second process ceiling — **FAIL with actionable diagnostics** in
  1.4 seconds:
  - `components/reader/ReaderPanels.tsx:566:21` — TS2304: cannot find
    `showQuotaExhausted`.
  - `components/reader/ReaderPanels.tsx:1231:17` — TS2367: comparison of
    `string` and `number` has no overlap.
  - `components/reader/ReaderPanels.tsx:1231:43` and `:1231:89` — TS2339:
    `TranslationResult` has no `code` property.
  - `pages/Landing.tsx:434:21` — TS2322: the Framer Motion element props are
    incompatible with the installed typings (`className` is rejected).
  - `pages/Reader.tsx:532:21` — TS2559: `PaperRecord` has no overlapping
    properties with the receiving translation-status shape.
- These are pre-existing frontend source/type-contract debt (the Landing
  finding may also involve dependency typings), not the root OOM or a
  temporary-config/environment failure. No diagnostic was hidden or fixed in
  this phase.
- Initial `cd backend && npm run typecheck` observed stale `.next/types` files
  referencing removed route modules and failed with TS2307. The official
  `cd backend && npm run build` then **PASSed** in 10.6 seconds, including
  Next.js type validation, regenerated those ignored artifacts, and emitted
  non-fatal local Redis connection warnings/dynamic-route notices. A subsequent
  `cd backend && npm run typecheck` — **PASS** in 0.7 seconds.
- Root `npm run build` remains the Phase 0 **PASS** baseline (`vite build`).

**Gate decision**

**BLOCKED — supported bounded frontend validation fails.** This supersedes the
Phase 0 provisional gate decision only as to its rationale: the root
`tsc --noEmit` OOM is an ad-hoc monolithic check and is not the repository's
supported validation contract. It is not itself a blocker. However, the
independent, correctly scoped Vite frontend check produces six actionable
TypeScript diagnostics, so neither PASS-A nor PASS-B applies under the Phase
0.5 decision rules.

**Next**

Resolve or explicitly accept the six bounded-frontend baseline diagnostics in
a separately authorized change, then rerun the same temporary 37-file
frontend check together with root `npm run build` and the backend official
build/typecheck. Do not start Phase 1 while this Phase 0.5 gate remains
blocked.

## 2026-09-04 — Phase 0.6: Baseline TypeScript remediation

**Goal**

Resolve only the six actionable diagnostics from the Phase 0.5 bounded Vite
frontend check. No DSH package, Mimir source, backend source, specialist
service, API contract, or product/UI structure was changed.

**Validation setup**

- Recreated the temporary, untracked
  `.paperviz-phase06-frontend-tsconfig.json`, extending root compiler options
  and including only the 37 Vite frontend files (`App.tsx`, `index.tsx`,
  `vite.config.ts`, `types.ts`, and `components`, `contexts`, `lib`, and
  `pages` TypeScript/TSX sources). It excluded `backend`, `node_modules`, build
  outputs, and the PDF/Python/translation service trees.
- Ran `./node_modules/.bin/tsc -p .paperviz-phase06-frontend-tsconfig.json
  --noEmit` after every independent repair group. The temporary config was
  deleted immediately after the final zero-diagnostic run and was not added to
  Git.
- The root `tsc --noEmit` was not run; it remains an ad-hoc mixed-repository
  scan, not the supported frontend validation contract.

**Diagnostics before, classification, root cause, and repair**

1. `components/reader/ReaderPanels.tsx:566:21` — `TS2304`,
   `showQuotaExhausted` cannot be found. Classification: **B. MISSING-TYPE**.
   `StudyAssistantPanel` called the quota-modal action without obtaining the
   typed action from its already-imported context hook. Added
   `const { showQuotaExhausted } = useQuotaModal();` in that component.
   Behavioral impact: none; the existing 402 chat-error branch can now invoke
   the same quota modal it already intended to invoke.

2. `components/reader/ReaderPanels.tsx:1231:17` — `TS2367`, a string
   translation status was compared with numeric HTTP status `402`.
   Classification: **F. STALE-TYPE**.
3. `components/reader/ReaderPanels.tsx:1231:43` — `TS2339`,
   `TranslationResult` has no `code` property. Classification:
   **F. STALE-TYPE**.
4. `components/reader/ReaderPanels.tsx:1231:89` — `TS2339`, the same stale
   `code` access. Classification: **F. STALE-TYPE**.

   The shared `apiRequest` rejects all non-OK responses and puts HTTP status
   and quota code on the thrown error; `translatePaper` therefore resolves
   only a `TranslationResult`. The stale success-path branch was unreachable.
   Removed it and retained the existing catch-path quota handling, which
   handles all `OVER_QUOTA_*` errors. Behavioral impact: none for reachable
   requests; successful responses still set their typed translation status and
   start polling, and non-OK quota responses still enter the existing catch
   branch. This is not a runtime feature change.

5. `pages/Landing.tsx:434:21` — `TS2322`, `motion.div` rejected
   `className`. Classification: **D. LIBRARY-TYPING**. Runtime React is
   `18.3.1`, but no root React declaration packages were pinned; transitive
   dependency resolution had installed React 19 declaration files. Framer
   Motion `11.0.8` references the React 18 `ReactHTML` declaration, so the
   React 19 declarations reduced the intrinsic motion element to `unknown`.
   Added root dev dependencies `@types/react@18.3.31` and
   `@types/react-dom@18.3.7`, then installed with
   `npm install --package-lock=false --ignore-scripts`. This changes only
   compile-time declarations; runtime React, Framer Motion, rendered markup,
   and animation behavior are unchanged. No lockfile existed and none was
   created.

6. `pages/Reader.tsx:532:21` — `TS2559`, `PaperRecord` had no overlap with
   the Bilingual panel's obsolete `paperData` shape. Classification:
   **F. STALE-TYPE**. The authoritative `GET /api/papers/[id]` response returns
   a `papers` record, while translated PDF URLs are supplied by the distinct
   translation-status endpoint that BilingualPanel already polls. Removed the
   obsolete prop, its unused interface fields, and its ineffective
   initialization effect. Behavioral impact: none: a `PaperRecord` from the
   documented endpoint never supplied those fields, and the existing status
   poll continues to populate the translated PDF URL.

No `any`, `as any`, `@ts-ignore`, `@ts-expect-error`, double assertion, or
non-null assertion was introduced by Phase 0.6.

**Files modified**

- `components/reader/ReaderPanels.tsx`
- `pages/Reader.tsx`
- `package.json`
- This worklog

**Diagnostics after**

- Initial bounded run: 6 diagnostics in 1.4 seconds.
- After the quota-context binding: 5 diagnostics.
- After the translation-response and stale `paperData` repairs: 1 diagnostic.
- After explicitly matching React 18 declaration packages: bounded frontend
  typecheck **PASS**, 0 diagnostics.

**Final verification**

- `./node_modules/.bin/tsc -p .paperviz-phase06-frontend-tsconfig.json
  --noEmit` — **PASS**, 0 diagnostics (before deleting the temporary config).
- Root `npm run build` — **PASS**. Existing `NODE_ENV=production` advisory and
  >500 kB Vite chunk advisory remain non-fatal.
- `cd backend && npm run typecheck` — **PASS**.
- `cd backend && npm run build` — **PASS**. Existing local Redis connection
  warnings and Next dynamic-route notices were emitted but did not fail the
  build.
- `git diff --check` — **PASS**.
- No temporary tsconfig, lockfile, or tracked build artifact remains. The
  existing Phase 0 documentation files remain untracked as they were before
  this remediation.
- Mimir was read-only. Its status remains the pre-existing modified
  `build/client-preset/tsdown.client.ts`, modified
  `packages/ui-mimir/src/client/ResearchPanel.module.css`, and untracked
  `.research/` plus `PAPERVIZ_MIMIR_LIGHT_UI_INTEGRATION_PLAN.md`; Phase 0.6
  made no Mimir changes.

**Gate decision**

**Phase 0 Gate = PASS.** The bounded frontend typecheck, PaperViz frontend
build, and backend official typecheck/build all pass. **Phase 0.6 supersedes
the Phase 0.5 BLOCKED state.**

**Next**

Phase 1 is authorized by the Phase 0 gate, but has not been started in this
phase. It requires the prescribed pre-implementation review before creating
any native DSH plugin skeleton source.

## 2026-09-04 — Phase 1: Native DSH Plugin Skeleton

**Goal**

Establish a minimal, independently buildable native PaperViz DSH plugin
surface. This phase deliberately contains plugin infrastructure only: one
sidebar-footer action, one native shell overlay, and one minimal shared shell
store. It does not embed the existing Vite application and does not migrate
any PaperViz product feature.

**Architecture decision**

- Chosen structure: **thin host entry + client surface package** at
  `packages/dsh-client-ui-paperviz`. It is not a PaperViz monorepo conversion;
  the existing root Vite application and its commands remain untouched.
- A client-only source implementation is sufficient: no PaperViz Remote,
  service, AI integration, backend integration, or host behavior is required
  for a sidebar action and an overlay. The deliberately empty `src/index.ts`
  is the thin host half required by the observed DSH client-plugin discovery
  convention; the browser half is declared by `package.json` through
  `dsh.client` and `exports["./client"]`.
- The package declares only the DSH client packages needed to make the two
  existing host slots available: UI layout, renderer, and sidebar. It does not
  import Mimir or any PaperViz backend/product dependency.

**Mimir / DSH evidence used (read-only)**

- `dsh-client-ui-mimir/package.json` demonstrates that a UI-only package may
  have an empty host `apply`, a `dsh.client` declaration, and a `./client`
  export.
- `packages/ui-mimir/src/client/index.ts` demonstrates `apply(ctx)`, one
  shared store, `ctx.slots.inject`, `sidebar.footer.action`, and
  `shell.overlay` registration. PaperViz uses only that structural contract,
  with its own `paperviz` ids and names.
- `packages/ui-mimir/src/client/store.ts` demonstrates `defineStore` with a
  store shared between both registrations. PaperViz narrows this to
  `{ open: boolean }` plus `toggleOpen` / `setOpen` actions.
- `build/client-preset/tsdown.client.ts` and `platform.ts` demonstrate the
  dynamic browser artifact contract: the client bundle registers itself via
  `window.__ModuleLoader__.load`, while platform modules stay external.

**Files added**

- `packages/dsh-client-ui-paperviz/package.json` and `package-lock.json`
- `packages/dsh-client-ui-paperviz/tsconfig.json`, `tsconfig.build.json`, and
  `tsdown.config.ts`
- `packages/dsh-client-ui-paperviz/src/index.ts` and `src/invariant.ts`
- `packages/dsh-client-ui-paperviz/src/client/{index,store,slots}.ts`
- `packages/dsh-client-ui-paperviz/src/client/PaperVizToggle.tsx` and
  `PaperVizPanel.tsx`
- `packages/dsh-client-ui-paperviz/src/client/PaperVizToggle.module.css` and
  `PaperVizPanel.module.css`
- package-local CSS declaration and ignore files.

No existing PaperViz application source, root package/workspace configuration,
backend, service, or Mimir file was changed by this phase.

**UI and style boundary**

- The sidebar action is named PaperViz and reports its current state through
  `aria-pressed`. It opens and closes the exact same store that drives the
  overlay.
- The native panel is a React DSH shell, not an iframe, WebView, external URL,
  or nested Vite root. It contains only PaperViz, `论文深度阅读`, `Native DSH
  Plugin`, and the four approved capability words.
- `PaperVizPanel.module.css` establishes a root-scoped PaperViz token seed:
  canvas `#f5f0e6`, primary `#a0522d`, accent `#BC4749`, text `#2C2C2E`, and
  paper `#fdfbf7`. Styles are CSS Modules and create no host global reset.
- The close control has an accessible label, visible keyboard focus, backdrop
  close, and Escape close. The Escape listener is registered only while open
  and is removed in the React effect cleanup.

**Lifecycle**

- Both registrations are context-owned through `ctx.slots.inject`; this is
  the observed slot lifecycle convention and waits for the host declarations
  before registration. No manual React root or persistent global listener is
  created by plugin `apply`.
- The only document listener is panel-local and its `useEffect` cleanup removes
  it on close/unmount. Reusing the shared store prevents a second panel state
  or duplicate registration on repeated actions.

**Validation**

- `cd packages/dsh-client-ui-paperviz && npm run typecheck` — **PASS**.
- `cd packages/dsh-client-ui-paperviz && npm run build` — **PASS**. This emits
  the DSH dynamic `lib/client.js` bundle plus host entries and declarations.
- `npm pack --dry-run` inside the native package — **PASS**; the distributable
  contains its host entries, dynamic client bundle, map, and declarations.
- A local DSH-contract harness evaluated the emitted bundle through
  `window.__ModuleLoader__.load`, invoked its `apply` with slot-registry-shaped
  context, and verified two registrations (`sidebar.footer.action` and
  `shell.overlay`), one shared store, initially closed state, five toggles,
  close, and reopen — **PASS**.
- The emitted client artifact contains the loader and both slot identifiers;
  a forbidden embedding-token scan is **PASS**.
- Recreated Phase 0's bounded legacy frontend config inside the repository,
  ran `./node_modules/.bin/tsc -p <temporary-config> --noEmit`, then deleted
  the temporary config — **PASS**, 0 diagnostics.
- Root `npm run build` — **PASS**. Existing `NODE_ENV` and large-chunk Vite
  advisories remain non-fatal.
- `git diff --check` — **PASS**.
- Mimir status before and after is identical: existing modifications to
  `build/client-preset/tsdown.client.ts` and
  `packages/ui-mimir/src/client/ResearchPanel.module.css`, plus existing
  untracked `.research/` and `PAPERVIZ_MIMIR_LIGHT_UI_INTEGRATION_PLAN.md`.
  Phase 1 made no Mimir edit.

**Runtime verification and gate decision**

No complete DSH host/runtime installation or plugin-loader configuration is
present in the available workspace. `/Users/Zhuanz/Desktop/dsh-Mimir-Academic-research`
is a plugin reference repository, not a runnable DSH host, and it is
read-only by scope. Therefore actual DSH startup, package discovery, sidebar
rendering, and browser click/close cannot be truthfully marked PASS here. The
build and contract harness are positive structural evidence only.

**Phase 1 Gate = BLOCKED for runtime verification only.** All source,
distribution, scoped typecheck, build, package-content, lifecycle-contract,
legacy-build, and no-new-Mimir-diff checks pass. Do not start Phase 2 until
this package is installed in an available DSH host and the real sidebar
open/close/reopen flow is observed.

**Next**

Provide or authorize a runnable DSH host integration environment, install the
package there, and verify discovery plus sidebar open/close/reopen before
deciding whether Phase 2 should begin.

## 2026-09-04 — Phase 1.5: Real DSH Runtime Environment Resolution

**Goal**

Replace the former host-availability blocker with a real, isolated DSH Web
runtime verification. This phase does not modify Mimir, the PaperViz product,
or the PaperViz plugin package.

**Resolved runtime identity (source and package-metadata evidence)**

- Host CLI: `@deepseek-ai/dsh@0.1.2-rc.1`, installed globally at
  `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh`; executable:
  `/opt/homebrew/bin/dsh`.
- Official host repository: `deepseek-ai/deepseek-harness` (declared by the
  installed CLI manifest). `dsh web` is its documented Web-profile launcher.
- Client loader: `@deepseek-ai/dsh-client-modules@0.1.2-rc.1`. Its installed
  README specifies the exact contract: an enabled loader row whose package
  declares `dsh.client`, exports `./client`, and contains a built
  `lib/client.js` is scanned and served from `/plugins`; the browser boot
  graph loads the artifact through `window.__ModuleLoader__`.
- The PaperViz artifact meets that client contract: its built `lib/client.js`
  begins with `window.__ModuleLoader__.load({ id: "dsh-client-ui-paperviz",
  factory })`. Its peer ranges accept the installed RC runtime
  (`>=0.1.2-alpha.4`); its development lock remains the Phase 1 alpha.4
  baseline.

**Isolated official-runtime procedure**

- Created a temporary workspace outside both repositories:
  `/tmp/paperviz-dsh-runtime-YwDL92`.
- Initialized the official `web` profile with a temporary `DSH_HOME`, then
  installed the local package via the documented command:
  `dsh plugin --profile web add /Applications/paperviz/packages/dsh-client-ui-paperviz`.
- The official CLI correctly reported that this Phase 1 package declares
  `dsh.client` but not `dsh.bundle`; therefore it is not auto-added as a
  profile bundle. The isolated profile's own official `cordis.patch.yml` added
  one loader row (`id: paperviz-native`, `name: dsh-client-ui-paperviz`) to
  activate its no-op host half. This test-only profile configuration is not a
  PaperViz or Mimir source change.
- Started the real host with `dsh --profile web --port 31815 --no-open` and
  `DSH_TELEMETRY_DISABLED=1`. It bound successfully on `127.0.0.1:31815`.

**Real browser-runtime verification — PASS**

- The native DSH Web shell rendered exactly one `PaperViz` sidebar button.
- Clicking it rendered a `dialog "PaperViz"` containing the native panel and
  the expected `Native DSH Plugin`, `论文深度阅读`, and approved capability
  text. No iframe or WebView was involved.
- Five real close/reopen cycles passed. After each close the dialog count was
  `0`; after every reopen it was exactly `1`.
- The real browser console contained no warnings or errors across discovery,
  first open, and all five lifecycle cycles.

**Gate decision**

**Phase 1 runtime-verification gate = PASS** for the discovered official
`@deepseek-ai/dsh@0.1.2-rc.1` host. The previous statement that no runnable
host was available is superseded.

**Scope and baseline**

- PaperViz product/package source: unchanged by this phase.
- Mimir: unchanged by this phase; its pre-existing dirty files remain
  `build/client-preset/tsdown.client.ts`,
  `packages/ui-mimir/src/client/ResearchPanel.module.css`, `.research/`, and
  `PAPERVIZ_MIMIR_LIGHT_UI_INTEGRATION_PLAN.md`.
- The temporary runtime is intentionally outside the repositories and is the
  only workspace/configuration created by this phase.

## 2026-09-04 — Phase 2: Design System + Shared Library UI Core

**Goal**

Turn the verified PaperViz native shell into a scoped Library surface without
copying `pages/Dashboard.tsx`, changing the DSH slot/loader lifecycle, or
migrating Reader, auth, backend, Supabase, or Mimir.

### Dashboard Port Map

| Area | Classification | Phase 2 treatment |
|---|---|---|
| Folder/project cards, paper-card material, search/filter, empty/loading/error presentation | PURE-UI / PRODUCT-LOGIC | Ported as a new shared `PaperVizLibraryView`, with product-domain props rather than Dashboard state. |
| Paper/project DTO normalization, defaults, counts and ordering | PRODUCT-LOGIC | Isolated behind `LibraryDataSource` and a narrow legacy compatibility mapper. |
| `useNavigate`, `useSearchParams`, direct modal orchestration, document click listeners | WEB-ADAPTER | Kept in `Dashboard.tsx`; the shared view emits `onOpenPaper(paperId)` and does not know routes. |
| `lib/api.ts`, `lib/cache.ts`, Supabase session and upload transport | DATA-ADAPTER / LEGACY-INFRA | Retained. `createLegacyLibraryDataSource(api, userId)` accepts the existing API as an injected bridge; neither view nor controller imports it or calls fetch/Supabase. |
| Profile, notifications, billing, feedback, trash, selection, project CRUD, upload implementation | PRODUCT-LOGIC plus legacy adapters | Deliberately retained in the legacy Dashboard; only the Library entry callback is represented here. |

### 2A — Native Design Foundation

- Expanded the existing `.paperVizRoot` boundary into native PaperViz tokens:
  canvas/paper/paper-deep, primary/strong/accent/seal, ink/text/border,
  success/warning/error; serif/sans/mono/wenkai fallback stacks; paper/card and
  resin materials; radius/shadow/focus/motion; and common spacing.
- All tokens stay underneath `.paperVizRoot`; no `:root`, host token, Mimir
  CSS, Tailwind runtime, Google font, or external font dependency was added.
- Added native CSS-module primitives for buttons, icon buttons, input, cards,
  chips/metadata, and warm loading/error/empty states.

### 2B — Shared Library Extraction

- Added `src/library/domain.ts`, `controller.ts`, `LibraryView.tsx`, and its
  CSS module. The view is a genuine presentation of existing Dashboard
  concepts: projects, paper titles/authors/year/type, project counts,
  paper-search filtering, paper material cards, and empty/loading/error state.
- `PaperVizLibraryController` is intentionally small and disposable: it owns
  only loading/result/error/refresh notifications. DSH shell state remains
  only `{ open }`.
- The view has no router, browser-global, HTTP, Supabase, cache, or DSH import.
  Its Reader boundary is `onOpenPaper(paperId)`.

### 2C / 2D — Native Mount and Compatibility Boundary

- Mounted `PaperVizLibraryView` inside the Phase 1 panel without changing the
  sidebar, overlay slot, loader module, or close lifecycle.
- `legacyAdapter.ts` provides the explicit compatibility bridge for existing
  `fetchPapers` and `fetchProjects`; it maps the documented `lib/api.ts` DTOs
  to the shared domain. The adapter is dependency-injected, so no native UI
  contains a `fetch('/api/...')` or `supabase.*` call.
- The default DSH source intentionally reports an auth-compatibility error.
  The DSH host has not proven access to a PaperViz browser/Supabase session;
  Phase 2 does not fabricate an identity or issue anonymous data calls.

### 2E — Validation and Runtime QA

- `cd packages/dsh-client-ui-paperviz && npm run typecheck` — **PASS**.
- `cd packages/dsh-client-ui-paperviz && npm run build` — **PASS**.
- `cd packages/dsh-client-ui-paperviz && npm pack --dry-run` — **PASS**;
  packed client bundle and declarations include the shared Library core.
- Recreated an untracked bounded Phase-2 frontend tsconfig (only Vite app
  sources), ran `./node_modules/.bin/tsc -p
  .paperviz-phase2-frontend-tsconfig.json --noEmit` — **PASS**, then removed
  that temporary config.
- Root `npm run build` — **PASS**. Existing NODE_ENV and large-chunk
  advisories are non-fatal.
- `cd backend && npm run typecheck && npm run build` — **PASS**. Existing
  local Redis connection warnings and dynamic-route notices are non-fatal.
- `git diff --check` — **PASS**.
- In the isolated official `@deepseek-ai/dsh@0.1.2-rc.1` Web runtime, the
  unique PaperViz sidebar action opened a native `dialog "PaperViz"` with the
  scoped Library error surface; the exact missing-auth message and retry
  button rendered. Three close/reopen cycles yielded `0,1,0,1,0,1` dialogs;
  browser console had **0 warnings/errors**. This proves native mount,
  CSS/layout, scrollable panel, button semantics, error state and lifecycle.

**Files added**

- `packages/dsh-client-ui-paperviz/src/library/domain.ts`
- `packages/dsh-client-ui-paperviz/src/library/controller.ts`
- `packages/dsh-client-ui-paperviz/src/library/legacyAdapter.ts`
- `packages/dsh-client-ui-paperviz/src/library/LibraryView.tsx`
- `packages/dsh-client-ui-paperviz/src/library/LibraryView.module.css`
- `packages/dsh-client-ui-paperviz/src/library/index.ts`
- `packages/dsh-client-ui-paperviz/src/client/libraryDataSource.ts`

**Files modified**

- `packages/dsh-client-ui-paperviz/src/client/PaperVizPanel.tsx`
- `packages/dsh-client-ui-paperviz/src/client/PaperVizPanel.module.css`
- This worklog

**Known limitation / gate decision**

**Phase 2 = PASS for native design system, shared Library core, native mount,
runtime lifecycle, and compatibility-adapter contract.**

**DATA-RUNTIME ENVIRONMENT-GATED:** the isolated DSH browser has no proven
PaperViz authenticated session, so real projects/papers, refresh success, and
the existing upload pipeline were not claimed as runtime-pass. The compatibility
bridge is present and typed, but may only be wired after the existing auth
session is safely exposed to the plugin. Reader remains intentionally unmoved;
`onOpenPaper` is ready for Phase 3.

Mimir stayed read-only; its pre-existing dirty baseline is unchanged. No files
were removed from PaperViz (other than the temporary untracked validation
tsconfig).

**Next**

Stop at the Phase 2 boundary. Phase 3 may connect `onOpenPaper` to a native
Reader only after its separate migration gate; an auth compatibility decision
is required before calling existing PaperViz data/upload APIs from DSH.

## 2026-09-04 — Phase 3: Native Reader Core + PDF Reading Loop

**Goal**

Port PaperViz's mature reading loop into the native DSH surface: Library
`onOpenPaper(paperId)` → router-free Reader → `react-pdf` rendering, page and
zoom state, resized reader layout, feature boundary, and back navigation. AI,
translation, visualization, notes, authentication, backend, and Mimir remain
out of scope.

### Reader Port Map

| Existing Reader area | Classification | Phase 3 treatment |
|---|---|---|
| `PDFViewer` document/page/text layer, loading/error, zoom and page concepts | PURE-UI / READER-DOMAIN | Ported as `src/reader/PDFViewer.tsx`, retaining `react-pdf` and `pdfjs`. Authenticated highlight persistence is deliberately not invoked. |
| `ResizableSplitter` drag, min/max panel widths, pointer cleanup | PURE-UI / READER-DOMAIN | Ported as a scoped pointer-based splitter relative to the plugin panel, with 30–70% PDF bounds. |
| `Reader.tsx` `useParams`, `useNavigate`, `useLocation` | WEB-ROUTER | Kept in legacy web Reader. Native navigation is `PaperVizShellState.view` plus `selectedPaperId`, `openPaper`, and `showLibrary`. |
| `fetchPaper`, R2/file URLs, cached fetch, Supabase user/highlights | DATA-ADAPTER / LEGACY-WEB-INFRA | Kept in legacy source. `ReaderDataSource` plus `createLegacyReaderDataSource` is the injected compatibility boundary; native UI/controller perform no fetch or Supabase calls. |
| Bilingual, assistant, vision, Tiptap notes, ETL/chat/notification/profile shell | FEATURE-PANEL / LEGACY-WEB-INFRA | Not ported. A small feature host/dock preserves the four layout entries as honest next-phase placeholders. |

### Shared Reader Architecture and router decoupling

- Added `src/reader/{domain,controller,ReaderView,PDFViewer,ResizableSplitter,
  FeaturePanelHost,legacyAdapter,unavailableDataSource}.ts(x)` and one scoped
  Reader CSS module. The Reader core accepts only `paperId`, `onBack`, and an
  injected `ReaderDataSource`; it has no HashRouter, `useNavigate`,
  `useParams`, `fetch`, `Supabase`, or DSH imports.
- `PaperVizReaderController` owns paper loading and memory-backed
  `ReaderPosition { paperId, page, zoom }`; the plugin shell owns only open /
  Library-or-Reader navigation. `savePosition` is an optional future adapter
  hook rather than a new persistence system.
- The existing Library boundary now calls `actions.openPaper(paperId)`. Back
  calls `actions.showLibrary()`. Closing resets the shell to Library, avoiding
  a stale selected paper on next open.
- Legacy `pages/Reader.tsx`, `components/reader/PDFViewer.tsx`, and
  `components/reader/ResizableSplitter.tsx` remain intact. This is a recorded
  incremental duplication boundary: the new core is adapter-driven and can be
  supplied to the web route after its broad legacy UI/profile/feature shell is
  separately decomposed; Phase 3 intentionally does not delete or rewrite it.

### PDF source and worker

- `createLegacyReaderDataSource(api)` maps the existing `fetchPaper` record to
  title + existing `file_url`; no R2/signed-URL logic is put in the viewer.
- Retained `react-pdf` / `pdfjs-dist` (no iframe or new PDF framework). The
  DSH bundle embeds the official pdf.js worker source as a local Blob worker,
  avoiding the legacy CDN worker and relative asset assumptions that do not
  hold under the DSH module loader. The browser bundle explicitly defines the
  browser-only `process` contract required by pdf.js/react-pdf.

### Layout and feature boundary

- Reader layout is panel-relative (`flex`, `min-height: 0`, scoped overflow),
  never `100vh`, body positioning, browser fullscreen, or a global reset. It
  keeps the source Reader's PDF / feature workspace / narrow feature dock
  hierarchy. Fullscreen is intentionally not exposed because no DSH fullscreen
  API was established.
- Translation, notes, assistant, and visualization have selectable UI slots
  only. They make no AI calls, translation calls, editor setup, mock results,
  or persistence writes.

### Files added

- `packages/dsh-client-ui-paperviz/src/reader/*` as listed above.

### Files modified

- `packages/dsh-client-ui-paperviz/src/client/{PaperVizPanel,store}.ts(x)`
- `packages/dsh-client-ui-paperviz/src/client/PaperVizPanel.module.css`
- `packages/dsh-client-ui-paperviz/{package.json,package-lock.json,tsdown.config.ts}`
- `packages/dsh-client-ui-paperviz/src/css-modules.d.ts`
- This worklog.

### Real DSH runtime evidence

- Host: official `@deepseek-ai/dsh@0.1.2-rc.1`, isolated Web profile, native
  plugin loader, `127.0.0.1:31816`.
- The existing non-sensitive `public/papers/PaperViz 使用指南.pdf` was served
  only by a temporary local CORS-enabled static server and injected only by
  temporary runtime instrumentation. The instrumentation was removed before
  final build; no fixture branch or URL remains in product source.
- After fixing the first real runtime issue (`process is not defined` from the
  pdf.js bundle), the native dialog visibly rendered the public fixture's
  16-page PDF and text layer. Browser console for a fresh post-fix tab was
  exactly `[]` at warning/error level. The browser requested the fixture and
  created a Blob worker; no CDN worker, iframe, or external PDF framework was
  used.
- Runtime interaction evidence: next page reached `2 / 16`, zoom reached
  `120%`, the Notes slot switched, and three close/reopen cycles produced
  `0, 1, 0, 1, 0, 1` dialogs. The splitter's constrained pointer implementation
  is present and scoped; automated CUA drag did not change its observed handle
  coordinate, so physical pointer-drag ergonomics remains a small manual-QA
  follow-up rather than a falsely claimed automated pass.

### Authenticated data loop

**ENVIRONMENT-GATED.** The isolated DSH host still has no PaperViz Supabase
session. No identity was forged, backend middleware changed, or test user
created. Therefore real Library data → real paper metadata/PDF URL and
authenticated highlight/position persistence are not claimed as passed. The
typed compatibility bridges are present.

### Validation

- Native `npm run typecheck` — **PASS**.
- Native `npm run build` — **PASS**; `npm pack --dry-run` — **PASS**.
- Bounded legacy Vite frontend typecheck — **PASS**, 0 diagnostics (temporary
  config removed immediately).
- Root `npm run build` — **PASS**.
- `cd backend && npm run typecheck && npm run build` — **PASS**. Existing
  Redis-refused and dynamic-route build output is non-fatal baseline noise.

### Gate decision

**Phase 3 = PASS** for the native Reader Core, router-free navigation,
react-pdf rendering and local worker, page/zoom controls, native panel layout,
feature boundary, and runtime lifecycle. **Authenticated data loop remains
ENVIRONMENT-GATED.** Mimir stayed read-only; no Mimir change is part of this
phase.

**Next**

Stop here. Decide whether the next audited migration should be AI Assistant or
Translation; do not begin either without a new DSH capability and auth review.

## 2026-09-04 — Phase 4A: DSH AI Capability Verification

### Real DSH contract evidence

The audited runtime is the installed official `@deepseek-ai/dsh@0.1.2-rc.1`
(`dsh`, `/opt/homebrew/bin/dsh`), not an inferred Mimir API.

| Concern | Source / API | Observed contract |
|---|---|---|
| Current session / creation | `@deepseek-ai/dsh-api-session-controller/client`, `ctx.sessions.list`, `ctx.sessions.create()`, `ctx.sessions.binding(id)` | Host-owned session identities; the list snapshot exposes `current`, and a binding resolves a session plus its event source. |
| Prompt submission | `client/contract/session.d.ts`, `SessionFace.prompt(content, mode, signal, requestId)`; higher-level `@deepseek-ai/dsh-client-ui-conversation/client`, `ctx.conversation.send(text)` | Prompt admission is asynchronous and returns acceptance only; it is not the assistant answer. `queue` appends and `steer` interrupts. |
| Assistant result / history | `client/contract/events.d.ts`, `SessionEventSource.subscribe()` / `getSnapshot()`; `dsh-session/types`, `assistant/chunk` and `assistant/message` | Results are an observable, durable session event stream. UI must assemble only `assistant/*` events and retain the unsubscribe. `loadOlder()` provides paged history. |
| Incremental output | `dsh-session/types.d.ts`, `assistant/chunk`; `dsh-session/chunk-rows` | The event vocabulary explicitly contains token-level streamed chunks and a final assistant message. |
| Cancellation | `SessionFace.cancel()` and `ctx.conversation.cancel()` | Explicit host cancellation exists and is scoped to the running session; capability is **supported**. |
| System/context / attachments | `dsh-llm/message.d.ts` roles include `system`; prompt content supports typed blocks and `dsh-attachment` image references | Host has typed context/message and image attachment primitives. Plugin-specific system-message injection and arbitrary attachments are **TODO-CONFIRM** for PaperViz. |
| Tools / citations | `tool/result` is a typed session event; no citation/source result field was found in the public client contracts | Tool-result support exists. Citation metadata is **TODO-CONFIRM**, so a PaperViz UI must not claim citations. |
| Model/provider | `dsh-llm` and Session Controller `selectModel()` | Model choice is host/session infrastructure. PaperViz must not own provider credentials; it should respect DSH user configuration. |

### Minimal real probe

- Started the real Web profile at `127.0.0.1:31816` and used the normal DSH
  composer (no direct provider call, mock, Mimir agent import, or PaperViz
  backend call).
- Submitted the non-sensitive prompt `Reply exactly with: PAPERVIZ_AI_OK`.
- The normal session UI showed the submitted user message, a live
  `Stop generating` control while the turn was running, then the visible final
  assistant response `PAPERVIZ_AI_OK` in approximately three seconds.
- This proves **session → prompt → assistant result → completion** in the real
  DSH runtime. It does not by itself prove PaperViz paper context delivery,
  PaperViz multi-turn UI, or citation behavior.

### Phase 3 splitter and Phase 4B gate

**BLOCKED BEFORE PHASE 4B — no Native Assistant source was added.** The actual
current Web profile contained only `dsh-mimir`. Installing the existing local
`dsh-client-ui-paperviz` package after a successful package build produced the
DSH CLI warning that it declares no `dsh.bundle`, so it is a plain dependency,
not an active profile layer. The live Host consequently has no PaperViz sidebar
action, dialog, Reader, or splitter to physically drag.

The diagnostic local-package installation was then removed; the Web profile is
back to its original single `dsh-mimir` dependency.

This is a runtime packaging/configuration defect, not evidence of a splitter
failure; Phase 4 instructions allow only a confirmed splitter fix at this
point. No host source, Mimir, PaperViz product source, authentication, backend,
or fake runtime surface was changed to work around it. Physical splitter QA and
the required Reader → PaperContext → DSH AI runtime chain cannot be honestly
claimed until a separately authorized native package activation repair restores
the real PaperViz Reader in the DSH profile.

### Legacy assistant port map (read-only)

- `components/reader/ReaderPanels.tsx:109` `StudyAssistantPanel`: **PURE-UI +
  CONVERSATION DOMAIN**, but currently coupled to browser fetch/SSE state.
- `pages/Reader.tsx`: **FEATURE-PANEL / WEB-ROUTER** selection shell.
- `backend/app/api/ai-assistant/route.ts`: **WEB-AI-INFRA / PROVIDER-INFRA /
  PERSISTENCE / SAAS-QUOTA**; retained untouched.
- **Superseded 2026-09-12:** the earlier `KEEP-SERVICE` context decision is
  withdrawn. Native PaperContext/retrieval must be deterministic and local;
  Assistant text generation uses DSH only, with no legacy provider fallback.

**Gate decision:** Phase 4A contract and minimal real AI probe are **PASS**.
Phase 4B is **BLOCKED** by the inactive native PaperViz package, so this phase
stops here as required. Mimir remained read-only.

## 2026-09-04 — Native bundle activation repair and user-review host

### Repair

The PaperViz package had the browser-side `dsh.client` declaration, but was
not a DSH profile bundle.  The official launcher therefore installed it as a
plain dependency and did not mount its host half, so client module discovery
never ran.

- Added `dsh.bundle.patch: "./cordis.patch.yml"` to
  `dsh-client-ui-paperviz/package.json`.
- Added the minimal self-activation patch, which inserts only
  `paperviz-native` with `name: dsh-client-ui-paperviz`.  Its host `apply()`
  remains deliberately no-op; the existing DSH `modules` row discovers the
  package's declared browser artifact.
- Added `cordis.patch.yml` to the published `files` list.  This matches
  Mimir's actual `dsh-mimir` bundle convention without importing, copying, or
  modifying Mimir.

### Verification and running Web Host

- Native package `npm run build` — **PASS**.
- `npm pack --dry-run` — **PASS**; the tarball includes
  `cordis.patch.yml`, `lib/index.mjs`, and `lib/client.js`.
- A fresh isolated official `web` profile at
  `/tmp/paperviz-dsh-web-UfCRF9` installed the local package through
  `dsh plugin --profile web add`.  Its generated `dsh.profile.bundles` now
  includes `dsh-client-ui-paperviz`; `dsh --dump-default-config` resolves the
  active `paperviz-native` row.
- Real `@deepseek-ai/dsh@0.1.2-rc.1` Web Host is running at
  `http://127.0.0.1:31815/` with `--no-open` and telemetry disabled.  The
  listener is Node PID 77679 on `127.0.0.1:31815`.
- In the real Web UI, exactly one `PaperViz` sidebar button is present.  Its
  native panel opens as one `dialog "PaperViz"`, displaying the Native DSH
  Plugin header and the honest authenticated-library unavailable state.
  Browser console warnings/errors: **0**.

This repair changes only the PaperViz DSH package metadata and bundle patch;
Mimir, the DSH host, and existing PaperViz product source remain untouched.

## 2026-09-05 — Phase 3.5: Remove Account Layer + Native Plugin Persistence Foundation

### Architecture decision and auth-removal map

The Native PaperViz product now owns one plugin-local data domain. It does not
create, infer, or substitute a DSH user identity. There is no native Supabase
client, JWT, `Authorization: Bearer`, `x-user-id`, profile, login, register,
password-reset, subscription, quota, or legacy authenticated API adapter in
`packages/dsh-client-ui-paperviz/src`.

| Classification | Existing web/SaaS surface | Native Phase 3.5 disposition |
|---|---|---|
| REMOVE (native) | `pages/{Login,Register,ResetPassword}.tsx`, `pages/auth/UpdatePassword.tsx`, `lib/supabase.ts`, login/profile/session UI | Not imported, bundled, or represented by the native plugin. Web distribution remains untouched. |
| REWRITE | `lib/api.ts` records and authenticated REST routes for projects, papers, reader position | Replaced for the native `Library → Reader` loop by a host repository over `paperviz_native`; no dual write. |
| HISTORICAL ONLY / DO NOT CALL | Legacy backend AI, remote translation and OCR/model services | Superseded for Native: all generated/translated text uses DSH only; bundled local non-AI PDF handling may replace extraction/layout/assembly. Notification and feedback require separate non-AI product adapters. |
| REMOVE-LATER | Web billing/quota/profile/feedback surfaces and Supabase schema/tables | Retained for legacy Web compatibility; no schema/table/backend-auth deletion was performed. |

The audit found the legacy ownership chain in `lib/api.ts` (JWT + `user_id`),
`backend/lib/auth.ts` (`x-user-id`), `backend/lib/quota.ts`, and the listed
account routes. Those are evidence for classification only, not authorization
to weaken the old backend's middleware.

### Proven DSH persistence and asset contract

The actual installed runtime is official `@deepseek-ai/dsh@0.1.2-rc.1`. Its
base Web profile mounts `@deepseek-ai/dsh-storage-json` at
`DSH_HOME/storages` and `@deepseek-ai/dsh-storage-domain` with backend `json`.
The audited API is host-only `ctx.storageDomain.open(spec)`: reads are
synchronous from the validated in-memory projection; queued writes resolve
only after durable backend acknowledgement; `domain.close()` drains writes.

`paperviz_native` is a version-1 `per-record` domain with `projects`,
`papers`, `reader_positions`, and reserved future `notes`, `highlights`, and
`reading_history` tables. This layout creates one atomic, mode-0600 JSON file
per record. It has no cross-process lock or cross-table transaction, which is
acceptable for this single local plugin domain and recorded as a future
multi-process/sync consideration.

PDF bytes deliberately do **not** enter structured JSON storage. The host
repository stores validated PDF uploads at
`DSH_HOME/paperviz/assets/v1/<assetId>.pdf` (private directory and mode 0600
files); the paper record stores only the stable asset ID. The browser receives
the PDF only through the narrow local `GET /paperviz/assets/<assetId>` route.
This is local/DSH-native first; R2 remains legacy compatibility only and was
not changed.

### Implementation

- Added host-only `native/domain.ts`, `native/repository.ts`, and `native/http.ts`.
  The repository is the only layer accessing `ctx.storageDomain` or managed
  asset paths.
- Changed host activation from a no-op to opening/closing the domain and
  registering only `/paperviz/library`, `/paperviz/import`,
  `/paperviz/reader-position`, and `/paperviz/assets/*`.
- Replaced the native unavailable/authenticated library and reader data sources
  with browser-safe adapters to that host service. The React UI still talks
  only to controller/data-source boundaries, never to DSH storage directly.
- Added native `<input type=file accept="application/pdf">` import. A first
  open now displays an empty library and “导入第一篇论文”, never an auth error.
- Removed the native package's legacy authenticated Library/Reader adapters
  and unavailable auth data sources. Existing Web/Supabase product code was
  not removed.

### Real DSH import/restart evidence

- Installed the packed plugin into the real `web` profile and confirmed the
  composed config contains `paperviz-native`; no Mimir row was edited.
- Imported the existing non-sensitive repository guide PDF through the real
  local host route as `PaperViz Phase 3.5 Persistence Fixture`.
- Real host returned a new stable paper ID; `GET /paperviz/library` returned
  the ready paper; `GET /paperviz/assets/<id>` returned `200`,
  `application/pdf`, and exactly `1,921,057` bytes.
- Saved reader position `{ page: 4, zoom: 1.4 }`, stopped the DSH web process,
  restarted the same real profile, then verified the Library record, position,
  and same PDF byte count all survived. The durable files observed were the
  paper and reader-position record under `DSH_HOME/storages/paperviz_native/`
  plus the managed PDF under `DSH_HOME/paperviz/assets/v1/`.
- Automated browser UI interaction could not be run because the available
  in-app browser blocks loopback navigation with `ERR_BLOCKED_BY_CLIENT`.
  The native host/API import → Library → Reader asset and restart loop is
  therefore **PASS**; a visible click-through/react-pdf render check remains
  an environment-limited manual QA item, not a claimed automated pass.

### Validation and scope

- `packages/dsh-client-ui-paperviz`: `npm run typecheck` — **PASS**.
- `packages/dsh-client-ui-paperviz`: `npm run build` — **PASS**.
- `npm pack --dry-run` — **PASS**; package contains its bundle activation,
  host artifact, client artifact, and current declarations only.
- `dsh --profile web --dump-config` — **PASS**; native bundle row is active.
- Mimir working tree was inspected read-only and remained pre-existing dirty;
  no Mimir files were modified by this phase.

**Gate decision:** Phase 3.5 native persistence foundation is **PASS** for
unauthenticated empty/import Library, local structured persistence, stable PDF
assets, Reader position persistence, and real DSH process restart. Notes,
highlights, history UI, legacy-library migration, cloud sync, and any AI or
translation migration remain explicitly out of scope.

## 2026-09-05 — Phase 4: DSH AI + PaperContext + Native Reading Assistant

### Phase 4A contract decision

**PASS.** The prior minimal real probe remains the response-observability
evidence: the official `@deepseek-ai/dsh@0.1.2-rc.1` Web composer accepted
`Reply exactly with: PAPERVIZ_AI_OK`, displayed the durable user message,
streamed a running turn, and produced final assistant text `PAPERVIZ_AI_OK`.
No PaperViz provider, API key, legacy SSE route, account layer, or Mimir code
participated in that probe.

| Capability | Status | Official client contract / runtime evidence |
|---|---|---|
| Current session, create/list/history | **SUPPORTED** | `@deepseek-ai/dsh-api-session-controller/client`: `ctx.sessions.list`, `create`, `binding`, and `SessionFace.loadOlder()`; the real probe used the current host session. |
| Prompt / queue / steer | **SUPPORTED** | `SessionFace.prompt(content, 'queue' | 'steer')` returns admission, not answer text. |
| Assistant output and streaming | **SUPPORTED** | `SessionBinding.eventSource.getSnapshot()/subscribe()`, `assistant/chunk` text deltas, and terminal `assistant/message` / `turn/end`. |
| Cancellation | **SUPPORTED** | `SessionFace.cancel()`; the host UI also showed its normal stop control during the probe. |
| DSH-owned history and model choice | **SUPPORTED** | Session event window is durable/paged; model selection is host/session owned. PaperViz does not select a provider or hold credentials. |
| Plugin system message, arbitrary attachments, citations | **TODO-CONFIRM** | Typed host primitives exist, but no public PaperViz-specific injection/citation result contract was proven. The UI never claims citations. |
| Plugin-defined tool | **TODO-CONFIRM** | Typed `tool/result` session events exist; defining a PaperViz tool is outside this phase. |

### Phase 4B implementation

- Added a DSH-free `PaperContext` domain and `buildPaperContext()` / prompt
  builder. It receives PaperViz paper identity/title, reader page/zoom, page
  count, current-page text, and selected text. Context hierarchy is metadata →
  current page → selection; it deliberately does not submit the full PDF or
  build RAG/retrieval.
- Extended the existing `react-pdf` page with `onGetTextSuccess` and a narrow
  selection event. This reuses the Reader's existing text-layer lifecycle; it
  does not reparse the document or change renderer architecture.
- Added a capability-driven `createDSHAssistantRuntime()`. It obtains only the
  currently selected host session, submits one typed text prompt, subscribes to
  the official event stream, publishes text deltas, awaits the new turn end,
  and calls host `cancel()`. The adapter is the only Phase 4 code importing the
  DSH session API.
- Replaced the native Reader's Assistant placeholder with a local message UI,
  current-page/selection summary, selected-text explanation action, streaming
  status, cancellation, safe text/Markdown-style rendering, and preserved TeX
  delimiters. Conversation state is intentionally in-memory presentation
  state; the underlying authoritative history is the DSH session log.
- Added `@deepseek-ai/dsh-api-session-controller@0.1.2-rc.1` as the package
  peer/dev dependency and bundle injection. After restarting the existing
  isolated DSH Web profile, its real boot manifest listed PaperViz with the
  session-controller injection. This fixes an otherwise real runtime contract
  gap; no host or Mimir source was altered.

### Validation

- Native package typecheck/build/pack dry-run — **PASS**.
- Native forbidden-path audit — **PASS**: the assistant imports no Supabase,
  legacy `ai-assistant`, provider, SSE, auth, backend, or Mimir path. The only
  package fetches remain its already-existing native Library/asset endpoints.
- Existing PaperViz Vite build — **PASS**.
- Existing backend typecheck/build — **PASS** (pre-existing Redis-refused and
  dynamic-route diagnostic output remains non-fatal baseline noise).
- `git diff --check` — **PASS**.
- Real DSH Web host restarted successfully at `127.0.0.1:31815`; its served
  boot manifest includes the active PaperViz client bundle and the required
  `@deepseek-ai/dsh-api-session-controller` injection. UI click-through is a
  manual QA item because the available automation still blocks localhost with
  `ERR_BLOCKED_BY_CLIENT`; no fabricated PaperContext answer is claimed.

**Gate decision:** Phase 4 is implementation-complete and contract-validated.
Full-document retrieval, citations, attachments, PaperViz-owned chat-history
UI, tool registration, and legacy AI service deletion are explicitly deferred.

## 2026-09-05 — Phase 5: Native Translation + Bilingual Reading

### Translation Port Map

| Existing surface | Classification | Native Phase 5 decision |
|---|---|---|
| `components/reader/ReaderPanels.tsx` `BilingualPanel` layout, page synchronisation, loading/retry/error affordances | PURE-UI / BILINGUAL-MAPPING | Ported the compact page-level source↔translation presentation into the existing native feature dock. Page binding is explicit; precise PDF paragraph-coordinate alignment is **TODO**. |
| `translatePaper`, status polling, cancel calls and `/api/papers/[id]/translate*` | WEB-API-GLUE / AUTH-GLUE | Kept only for legacy Web. Native client does not call them and exposes no browser-visible credentials. |
| `translation_service/main.py`, Celery task, `pdf2zh-next`, R2/Supabase records and callback flow | HISTORICAL LEGACY SERVICE | **Superseded 2026-09-12; prohibited for Native.** Whole-document translated text must come from DSH; bundled local non-AI PDF extraction/layout/assembly owns the artifact lifecycle. |
| PDF.js text layer (`NativePDFViewer.onGetTextSuccess`) | BILINGUAL-MAPPING | Reused as the current-page text source; no duplicate parser and no string-length paragraph alignment heuristic. |
| Reader selected text | TRANSLATION-DOMAIN | Reused as an ephemeral selection-translation source. |
| `paperviz_native` storage | PERSISTENCE | Added page translation records only. Selection translations remain memory/cache-only. No `user_id`, Supabase dual-write, or credentials. |

### Implementation

- Added a DSH-free translation domain: `TranslationMode` (`selection`, `page`, `document`), lifecycle states (`idle`, `running`, `success`, `error`, `cancelled`), typed errors, `TranslationRuntime`, and an explicit (currently gated) `DocumentTranslationRuntime` port.
- Added `PaperVizTranslationController`; Reader UI delegates text generation exclusively to the DSH adapter. No remote/specialist AI service is permitted. Cache keys bind `paperId`, `page`, normalized-source hash, `zh-CN`, and mode. Page source changes produce a new key, so an old page result cannot be labelled as current.
- `DSHTextTranslationRuntime` reuses the Phase 4 official session controller/event observer and cancellation semantics. The public DSH API has no hidden/plugin-only session primitive, so it creates one dedicated **unselected** DSH translation session per plugin runtime. Translation prompts never enter the current Reading Assistant session or that panel's local transcript. This is an explicit, observable session strategy rather than a fabricated hidden channel.
- The native Reader dock now supplies selected-text and current-page translate actions, incremental text while the DSH turn streams, retry/retranslate, `NO_TEXT` / `AI_UNAVAILABLE` / `TRANSLATION_FAILED` errors, and source-versus-Chinese page-level bilingual display. The prompt instructs the model to preserve terminology, equations, citations, variables, acronyms, and structure and return translation only.
- Bumped `paperviz_native` to schema version 2 and added a `translations` table. Host-only `/paperviz/translations/page` GET/PUT routes are the sole persistence path; page records contain `paperId`, `page`, source hash/text, Chinese translation, mode, and timestamp. No short selection history is persisted.
- Whole-PDF panel status is deliberately `DOCUMENT_SERVICE_UNAVAILABLE`, not a spinner or fake request. The existing service needs a UUID/R2-or-URL input and internal authentication; passing a DSH-local absolute asset path would be unsafe and unsupported. Its progress/cancel/artifact contract remains intact for the legacy application pending a separately verified host-side asset bridge.

### Validation and remaining runtime gate

- `packages/dsh-client-ui-paperviz`: `npm run typecheck`, `npm run build`, and `npm pack --dry-run` — **PASS**.
- Existing PaperViz `npm run build` — **PASS** (only its pre-existing Vite `NODE_ENV` and chunk-size warnings).
- `git diff --check` — **PASS**.
- Forbidden-path audit — **PASS**: new translation client code imports no Supabase, legacy API route, R2, internal token, provider key, backend, or Mimir module. Browser fetches are restricted to the existing same-origin PaperViz host routes.
- Real DSH manual UI/answer QA remains **ENVIRONMENT-LIMITED** until the rebuilt package is installed/restarted in the running profile and an operator supplies a live DSH-capable session. No translation output, formula preservation, or document-service task has been claimed without that evidence.

**Gate decision:** Quick selection/page translation and page-level bilingual UI are implementation-complete with an isolated DSH-session strategy. Exact paragraph alignment and the whole-PDF document route remain correctly scoped **TODO/GATED**; no legacy backend, service, auth, R2, Supabase, or Mimir source was changed.

## Phase 5.5 — UI Fidelity Restoration

### Audit summary

Used the runnable old Vite Web as the visual baseline, then compared its
`index.html`, Dashboard, Reader, Assistant, and translation source with the
real native DSH Web panel. Full quantified evidence and all deferred work are
in `PAPERVIZ_UI_FIDELITY_AUDIT.md`.

### P0 and P1 remediation

- **P0:** Removed the non-product `Native DSH Plugin` header label. The native
  header now presents a small PaperViz mark, product name, and the required
  close affordance only.
- **Tokens/type:** Corrected brand-font precedence to Noto Serif/Newsreader
  and Noto Sans/Inter, then established the shared 4/8/12/16/20/24/32 spacing,
  2/8/12/16/pill radius, and legacy resin-shadow semantics.
- **Primitives/material:** Restored the compact Amber Resin pill button,
  quiet icon control, warm input edge, broad-surface-only paper noise, paper
  card spine/asymmetric edge/3:4 ratio, and project folder spine/3:2 label.
- **Layout:** Restored the 65px product header, panel-relative 32px content
  rhythm, 60px Reader toolbar, narrow warm splitter, and 64px feature dock.
- **Assistant/translation:** Restored message/composer and source-text paper
  surfaces while retaining their existing controller/runtime behavior.

No product state, controller, repository, persistence, AI, translation,
legacy Web, Mimir, DSH Host, iframe, WebView, or Tailwind-CDN architecture was
changed.

### Runtime / validation

- Native `npm run typecheck`, `npm run build`, and `npm pack --dry-run` —
  **PASS**.
- Legacy `npm run build` — **PASS** (existing `NODE_ENV` and chunk-size
  advisories only).
- Bounded legacy frontend `tsc --noEmit` (the established Vite application
  source set) — **PASS**, 0 diagnostics; its temporary config was removed.
- Backend `npm run typecheck && npm run build` — **PASS**. Existing local
  Redis-refused and dynamic-route prerender diagnostics remain non-fatal
  baseline output.
- `git diff --check` — **PASS**.
- Rebuilt and reinstalled the local PaperViz package into the real `web` DSH
  profile, then restarted the profile with `@deepseek-ai/dsh@0.1.2-rc.1`.
  Live computed-style verification reports a single dialog, 65px header,
  corrected Noto Serif/Noto Sans stacks, 36px resin upload button, close then
  reopen `0 → 1`, and no console warning/error.

### Remaining fidelity work

Native text glyphs still need a bundled/licensed vector-icon decision (P2).
The refreshed DSH profile currently has zero local papers, so populated
Reader/Assistant/Translation screenshots remain environment-gated; none were
fabricated. Existing Reader/PDF/AI/translation behaviors remain intact and
require a real local paper for populated interaction QA.

## 2026-09-05 — Phase 5.6: Resizable Shell + Reader Feature Dock

**Goal and boundary**

Correct the native shell geometry and restore the old Reader's independent right Feature Dock before Phase 6. Only the native PaperViz package and its audit/worklog documents changed; DSH Host, Mimir, legacy Web behavior, AI, translation, notes, and visualization functionality did not.

**Shell audit / architecture**

- `PaperVizPanel` owns the fixed scoped root/backdrop/absolute panel; DSH supplies only `shell.overlay` and dialog semantics. The old fixed PaperViz `inset: 8vh 9vw` was the sole size control.
- The new shell has session-only `{ width, height }` state in the existing Shell store, default 80vw × 80vh, center positioning, min `720 × 480`, and max viewport minus 32px. At the actual 1280×720 Host: default `1024 × 576`, min `720 × 480`, max `1248 × 688`.
- The min derives from the existing Reader's 30% PDF floor, 8px splitter, 160px workspace floor, 64px dock and toolbar/reading height—not a speculative breakpoint. PaperViz-owned edge/corner pointer handlers perform capture, clamp, and complete cursor/listener cleanup; the corner mark is a restrained 7px caramel indicator.

**Old Dock evidence → restoration**

- `pages/Reader.tsx`, `components/Icon.tsx`, and the old splitter establish `PDFViewer + active rightPanel + rightSidebar`; source mappings are `translate/全文翻译`, `edit_note/灵感便笺`, `psychology/研读助手`, `visibility/论文视界`. Source geometry: 44px buttons, 16px radius, 20px rhythm, warm active shadow, quiet gray paper hover and tooltip.
- Before: Native `FeaturePanelHost` privately owned state and produced duplicate `.featureTabs`; `FeatureDock` had inert two-character labels.
- After: `ReaderView` binds active feature state, `FeaturePanelHost` owns content only, and the fixed 64px Dock owns selection. It uses bundled Material-style vectors plus `aria-label`/title, hover/active/focus-visible states. Existing Assistant/Translation implementations and Notes/Vision placeholders were retained.
- Real QA exposed a first-drag timing race in the old native splitter. Its pointer flow now uses capture plus window move/up/cancel cleanup, still entirely PaperViz-scoped.

**Files modified**

`src/client/store.ts`, `src/client/PaperVizPanel.tsx`, `src/client/PaperVizPanel.module.css`, `src/reader/ReaderView.tsx`, `src/reader/FeaturePanelHost.tsx`, `src/reader/ReaderView.module.css`, `src/reader/ResizableSplitter.tsx`, `PAPERVIZ_UI_FIDELITY_AUDIT.md`, and this worklog.

**Verification — PASS**

- Native `npm run typecheck`, `npm run build`, `npm pack --dry-run`, and `git diff --check`: **PASS**.
- Real `@deepseek-ai/dsh@0.1.2-rc.1` at 1280×720: mouse right grow/shrink `1024 → 1075 → 1001px`; bottom grow `576 → 621px`; corner reached clamp `720 × 480px`; close/reopen retained that session size.
- A persisted PDF loaded in Reader. The separate four-button dock rendered, Assistant selection set `aria-pressed=true`, Translation and placeholders remained available, and duplicate in-workspace switching did not return.
- Physical splitter drag moved `x=676.875 → 716.875px`. Console warnings/errors: **0**.
- No Mimir or `@deepseek-ai/dsh` source/config changed. The DSH profile uses the existing local package link; the live Web process is QA infrastructure only.

## 2026-09-05 — Phase 6: Native Highlights, Notes, and Reading History

**Goal and boundary**

Port the old Reader's annotation/note product semantics into the single local
`paperviz_native` DSH domain. No Supabase identity, old REST API, browser
storage, AI, translation, visualization, legacy Web, backend, Mimir, or DSH
Host code was changed.

**Port map (old → native)**

| Legacy product behavior | Legacy source/schema | Native replacement |
| --- | --- | --- |
| Highlight owns PDF selection text, JSON position data, color and optional annotation | `highlights` in `supabase/schema.sql`; `backend/app/api/highlights/*` | `nativeHighlightRecord` in `paperviz_native.highlights`; host-only `/paperviz/highlights` CRUD |
| Selection geometry was React-PDF-highlighter specific | `position_data JSONB` | `PdfTextSelection` maps browser range rectangles to `[0,1]` page-local rectangles. The React-PDF page overlay reprojects them at every persisted zoom/viewport size. |
| Notes are per-paper, newest first, create/update/delete; legacy quote blocks carry page/text | `notes` schema/API; `InspirationNotesPanel.tsx` + `PdfQuoteBlock` | `nativeNoteRecord` and native Notes panel, with plain durable title/content plus `quoteText`/`quotePage` linkage. |
| Reading progress is page + zoom | legacy Reader state; existing native `reader_positions` | existing reader position is retained; every save writes a `position-saved` event and every Reader open writes an `opened` event to `reading_history`. |

**Native schema migration**

- `paperVizNativeDomainSpec` moves from v2 to v3 with `compatibleVersions: [2]`.
  Phase 3.5 had already reserved the three tables; v3 replaces those placeholders
  with strict product schemas. Defaults deliberately parse an empty v2
  reservation record, so a pre-existing local domain opens safely and its next
  write receives the v3 record shape. No user IDs enter any record.
- The browser cannot access DSH storage directly. It uses narrow local host
  routes; `PaperVizNativeRepository` is the sole code that sees the domain.
  PDF bytes remain managed assets and never enter the JSON domain.

**Implementation notes**

- The Reader captures a text `Range` only when it belongs to the current
  `.react-pdf__Page`, filters empty rectangles, normalizes them against that
  page's actual bounds, and presents scoped “高亮 / 引用到笔记” actions.
- Highlighters reload on paper/page change and render with percentage geometry;
  they therefore remain compatible with the persisted reader zoom rather than
  saving transient CSS pixels.
- Notes use deliberately plain text instead of importing the old HTML/Tiptap
  editor into DSH. Creating a quote note switches to Notes and preserves both
  the quote in the content and its independent page/text linkage. Edit and
  delete are native domain CRUD.
- The test probe was deleted after restart verification; no fixture highlight
  or note remains in the user's PaperViz domain.

**Verification — PASS**

- Native `npm run typecheck` and `npm run build`: **PASS**.
- Real `@deepseek-ai/dsh@0.1.2-rc.1` Web Host was restarted with its existing
  local linked PaperViz package. `/paperviz/reading-history` returned HTTP 200,
  proving the host loaded the v3 route set.
- Against the pre-existing local paper `eabc886d-0570-4c29-a35d-2819212d18fb`,
  a normalized highlight and a quote-linked note were created through the real
  host API, DSH was restarted, and both records reloaded byte-for-byte from
  `paperviz_native`. Both probes then returned HTTP 204 on deletion.
- `git diff --check`: **PASS**. Mimir and the legacy PaperViz product/backend
  source were not changed by this phase.

## 2026-09-08 — Phase R0: Initial Full Product Parity Audit Snapshot

### Evidence and inventory

- Old Web, Native source, backend/services and schema contracts were audited
  from the old product outward. The old Vite app was started at
  `127.0.0.1:3000`; Landing and Login were observed during the initial pass.
  A retained authenticated Dashboard upload-modal screenshot was subsequently
  admitted into the R0 ballot. No paired legacy Reader runtime was captured;
  therefore Reader runtime parity, not every authenticated surface, remains
  gated.
- The real DSH Web host at `127.0.0.1:31815` loaded PaperViz, opened an existing
  local 25-page PDF and displayed the actual native Library/Reader/translation
  states. The document translation panel reported `DOCUMENT_SERVICE_UNAVAILABLE`.
- The canonical matrix is `PAPERVIZ_FULL_PARITY_AUDIT.md`; area evidence is in
  `artifacts/parity/r0-library-audit.md`, `r0-reader-audit.md`, and
  `r0-services-audit.md`. The action inventory has 199 rows: PASS 0, PARTIAL
  29, WRONG 23, MISSING 121, INTENTIONALLY-REMOVED 15, ENV-GATED 9,
  LEGACY-ONLY 2.
- These counts are the immutable initial R0 snapshot, not the current ledger.
  The audit superseded previous broad PASS statements. In particular, native
  notes are not product-equivalent to the old rich autosaving editor; whole
  document translation is unavailable; and assistant/translation event
  ownership had a source-demonstrated P0 correctness defect at that snapshot.

### 2026-09-12 current R0/R1 checkpoint

- The canonical stable-ID ledgers now contain L01–L86, R01–R70 and S01–S43.
  Mechanical totals are PASS 0, PARTIAL 28, WRONG 18, MISSING 113,
  INTENTIONALLY-REMOVED 15, ENV-GATED 23 and LEGACY-ONLY 2: total 199.
- R05/R06 and R23–R36 were refreshed after continuous-reader and selection
  source recovery; S14/S15 were refreshed after turn correlation. They remain
  ENV-GATED/PARTIAL until paired runtime evidence exists.
- Runtime evidence now distinguishes the authenticated legacy upload modal
  from the still-missing legacy Reader ballot. Inventory completeness is PASS
  for the declared boundary; runtime parity remains OPEN.
- The old-Web checkout had pre-existing tracked changes before this R0
  documentation remediation. They remain semantically unresolved; no clean or
  read-only-tree claim is made.
- Architecture policy is now final: all generated/translated text uses DSH.
  Only bundled local non-AI PDF validation, extraction, geometry, rendering,
  assembly and managed-asset persistence are allowed around DSH output.

## 2026-09-08 — Phase R1: Selection and Highlight Recovery (in progress)

### Target parity contract

The old PDF selection toolbar has three highlight colors, red underline,
overlap toggle, eraser, quote, copy and close actions anchored to the selected
range. Native had a fixed bottom bar with only fixed-yellow highlighter and
quote. R1 restores the missing native action/data/rendering path while keeping
the local `paperviz_native` architecture.

### Implementation

- Added `highlight`/`underline` type to the native highlight record with a
  default that reads v3 records created before this field existed.
- Added typed host-route validation, underline rendering, selection anchor
  geometry, the original yellow/red/cyan choices, overlapping toggle, eraser,
  copy fallback, explicit close and Escape dismiss.
- Quote transfer now carries the selected page atomically into Notes rather
  than reading the current page later.

### Validation

- Native `npm run typecheck` and `npm run build` — **PASS**.
- Native `npm pack --dry-run` from the package directory — **PASS**.
- First rebuilt-host opening exposed React error #310 (a conditional Hook in
  Reader after the loading early return). The Hook was moved into the fixed
  Hook section, the package rebuilt, and the real DSH host restarted.
- Real DSH now reopens the existing `Mobile-Agent-v3.5-arxiv` paper at its
  persisted 12/25 position with no Reader console error. A temporary underline
  record was created through the real host route, survived another host restart
  byte-for-byte, and was deleted; the follow-up query returned an empty set.
- The available UI automation could not create a browser text range inside the
  PDF text layer, so toolbar click/toggle/erase/copy visuals remain
  **ENV-GATED**, not PASS.

## 2026-09-08 — Phase R1: DSH Assistant and Translation Turn Ownership

### Target parity contract

One PaperViz request must own exactly one DSH turn. No earlier transcript entry
or unrelated queued turn may populate the panel, and interrupted translation
text must not be persisted as a successful result.

### Implementation

- Added a shared DSH turn adapter using only the public session-controller
  contract: it registers an identified submission, matches its durable
  `user/message`, derives the matching turn and filters stream/final/end events
  by that turn number.
- Assistant and Translation now share this adapter. Interrupted turns produce a
  typed cancellation result; Assistant renders interrupted state and Translation
  does not cache/save its partial output. Translation cache reads now have a
  recoverable error path.

### Validation

- Native `npm run typecheck`, `npm run build`, and `git diff --check` —
  **PASS**.
- The installed DSH declarations document `beginSubmission`, request IDs,
  `turn/start`, `assistant/chunk`, `assistant/message` and `turn/end`; the new
  code compiles directly against those contracts.
- No unsolicited DSH AI prompt was submitted into the user's selected session.
  Real response correlation/cancel UI is therefore **ENV-GATED** rather than
  claimed as PASS.
