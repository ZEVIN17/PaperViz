# PaperViz Full Product Parity Audit

## R0 evidence boundary

This is the product baseline for R1/R2. The old Vite application is product
ground truth. R0 did not intentionally edit it, but the checkout already had
tracked changes in `components/reader/ReaderPanels.tsx`, `pages/Reader.tsx` and
`package.json` before this documentation remediation. Those changes are
pre-existing task state, remain semantically unresolved, and must not be
described as a clean/read-only tree. The legacy app was started at
`127.0.0.1:3000`: Landing, Login and an authenticated Dashboard upload modal
were captured; a paired legacy Reader state was not captured. The native
plugin was exercised in the real DSH Web host at
`127.0.0.1:31815`: PaperViz opened its Library and an already-local PDF,
restored page 12/25, rendered the four-entry dock, and showed the actual
`DOCUMENT_SERVICE_UNAVAILABLE` document-translation state. Thus runtime
observations are stated as such; source equivalence is **ENV-GATED**, never
**PASS**.

Status definitions: **PASS** means equivalent behavior has been observed in
both runtimes; **PARTIAL** exists but misses contract behavior; **WRONG**
implements a conflicting product behavior; **MISSING** does not exist;
**ENV-GATED** has source support but lacks paired-runtime confirmation;
**INTENTIONALLY-REMOVED** is an approved account/SaaS removal; **LEGACY-ONLY**
is retained only for legacy infrastructure or an unimplemented legacy UI.
**NATIVE-ONLY / EXCLUDED** labels useful Native enhancements that are not part
of the 199-row old-Web parity denominator.

### Non-negotiable product and architecture constraints

- Native must reproduce every relevant old-Web feature, state transition,
  interaction and visual treatment as closely to 1:1 as the DSH host permits.
  A different technical implementation is allowed; a different user-visible
  product contract is not. Any unavoidable host deviation must be named,
  evidenced and approved rather than silently classified as parity.
- All Assistant responses, selected/page translation, whole-document
  translated text, OCR correction that generates text, and every future
  generative operation must run only through DSH's own AI session/runtime.
  Third-party model APIs, legacy LLM proxies, remote/specialist AI services and
  sidecar AI workers are prohibited. Legacy AI/translation services are
  historical contract evidence only and must never be connected to Native.
- Native may use bundled local **non-AI** PDF mechanics only: byte validation,
  parsing/extraction, page rasterization, text-layer coordinates, asset
  storage, layout reconstruction and PDF assembly. These mechanics may
  prepare inputs or package DSH output, but may not generate or translate text.
- Removing account, billing, quota and Supabase identity does not authorize
  removing unrelated product behavior such as projects, Notes, Reader,
  feedback or product notices.

## Executive summary

The source inventory contains **199 action-level rows**. After the first R1
selection and turn-ownership recovery it is **0 PASS**, **28 PARTIAL**, **18
WRONG**, **113 MISSING**, **15 INTENTIONALLY-REMOVED**, **23 ENV-GATED**, and **2
LEGACY-ONLY**. The three supporting inventories hold the current auditable
checkpoint by area: `artifacts/parity/r0-library-audit.md` (86 rows),
`artifacts/parity/r0-reader-audit.md` (70 rows), and
`artifacts/parity/r0-services-audit.md` (43 rows). The previous coarse claims
that Reader, Notes, Assistant and Translation were complete are not supported.
P0 is the incomplete native reader annotation workflow and the unavailable
whole-document translation route; P1 is library/project parity, notes-editor
semantics, assistant session/history behavior and Reader controls.

The architecture distinction is valid: Web historically used HashRouter,
Supabase identity, Next API routes, R2 and remote job services; Native uses a
DSH dialog, managed local assets, host routes and `paperviz_native` records.
The old remote services are evidence, not permitted Native dependencies. This
distinction does not justify
different user-visible actions, state transitions or visual design. Legacy
backend AI calls must be replaced by DSH-native AI while preserving the old
prompt/context/stream/cancel/result contract.

### Action-level inventory manifest and statistics

| Inventory | Scope | Rows |
|---|---|---:|
| `artifacts/parity/r0-library-audit.md` | Shell, Landing, auth, Dashboard, library, projects, upload, settings, notices, feedback | 86 |
| `artifacts/parity/r0-reader-audit.md` | Reader, PDF, selection, annotations, Notes, workspace | 70 |
| `artifacts/parity/r0-services-audit.md` | Assistant, translation, Vision, backend/services/migrations | 43 |
| **Total** | All old-Web product actions in the requested source boundary | **199** |

| Status | Count | Checkpoint meaning |
|---|---:|---|
| PASS | 0 | no row has paired old-Web and Native runtime proof |
| PARTIAL | 28 | action exists but misses part of its component/state/visual contract |
| WRONG | 18 | current behavior conflicts with old-Web behavior |
| MISSING | 113 | no Native action exists |
| ENV-GATED | 23 | source path exists but paired-runtime proof is unavailable |
| INTENTIONALLY-REMOVED | 15 | approved account/SaaS removal |
| LEGACY-ONLY | 2 | inert or unfinished legacy affordance |
| **Total** | **199** | must equal the inventory manifest |

These are the reconciled counts after the continuous-reader and
selection/annotation changes described below. The three action tables are the
single current status ledger: `L01–L86`, `R01–R70`, and `S01–S43`. Recompute it
from repository root with:

```sh
awk -F'|' 'BEGIN { split("PASS PARTIAL WRONG MISSING ENV-GATED INTENTIONALLY-REMOVED LEGACY-ONLY", a, " "); for (i in a) c[a[i]]=0 } /^\| [LRS][0-9][0-9] / { s=$6; if ($2 ~ /^ L/) s=$7; gsub(/^ +| +$/, "", s); c[s]++; n++ } END { for (k in c) print k, c[k]; print "TOTAL", n }' artifacts/parity/r0-*-audit.md | sort
```

Expected total is 199 with the exact status counts above. Aggregate rows below
cite the controlling action IDs wherever a single set of IDs exists; aggregate
status never overrides the detailed ledger.

## Feature matrix

| Area | Feature | Old Web contract | Native current | Status | Evidence | Gap / target | Files |
|---|---|---|---|---|---|---|---|
| Landing | Product landing and sections | Public orientation, feature/about anchors, carousel and legal modal | No native product-orientation equivalent | MISSING | L01–L08; `App.tsx:31`; `pages/Landing.tsx` | DSH entry may differ, but relevant orientation/design needs a 1:1 adaptation or explicit approval to remove | `pages/Landing.tsx`, `PaperVizPanel.tsx` |
| Auth | Login, registration, reset, password update | Dedicated routes and Supabase session | No identity/account UI | INTENTIONALLY-REMOVED | L09–L16 | Approved removal | legacy auth pages |
| Shell | Dashboard route | Authenticated product home | Dialog opens Library, close/reopen | PARTIAL | `App.tsx:36`; DSH runtime | Library is usable but Web dashboard information architecture is absent | `Dashboard.tsx`, `PaperVizPanel.tsx` |
| Shell | Close / reopen | Route navigation | Close affordance and re-open from DSH sidebar | ENV-GATED | native runtime click-through | Retest paired state after R1 | `PaperVizPanel.tsx` |
| Shell | Resizable panel | Web viewport-based reader layout | Native dialog with persisted session size | ENV-GATED | prior real DSH evidence | Native enhancement; verify reader layout at min/max | `store.ts`, `PaperVizPanel.tsx` |
| Profile | Avatar/name/email/password/billing | Dashboard settings modal | No account setting | INTENTIONALLY-REMOVED | `pages/Dashboard.tsx`; account routes | Approved account removal | legacy settings |
| Settings | Product preference affordances | One non-persisted update checkbox plus one unfinished weekly-report affordance; no reader-language/display setting | No plugin preference surface | MISSING (L74); LEGACY-ONLY (L75) | L74–L75 | Reproduce only the actual update affordance or record an explicit removal; do not invent reader settings | Dashboard/settings sources |
| Notifications | Product update/system inbox, read/detail state | Dashboard center plus API records | No native equivalent | MISSING | L76–L79 | Do not infer account removal for product notices; adapt or obtain explicit removal decision | native shell/domain |
| Feedback | Submit issue/feature feedback | Settings panel posts feedback | No native feedback | MISSING | L80–L86 | Product feedback is not account-only; add local/host feedback path or intentional decision | `FeedbackSettings.tsx` |
| Quota | Usage/tier warning and upgrade | Global quota modal, tier APIs | No quota UI | INTENTIONALLY-REMOVED | `App.tsx:27-28`, quota routes | Native has no account quota | legacy quota |
| Library | Refresh local catalog | Fetch current library | Refresh button reloads | ENV-GATED | `LibraryView.tsx:51-53`; DSH runtime | Verify host error/retry flow | library controller/data source |
| Library | Import PDF | Upload and create paper record | Native upload action and managed local asset | ENV-GATED | DSH Library button; native data source | Exercise import/reopen/restart with disposable PDF | `libraryDataSource.ts` |
| Library | List paper cards | Cards show title, metadata, selection affordance | Cards show title/authors/type/year | PARTIAL | `Dashboard.tsx`; `LibraryView.tsx:12-20` | Missing status/tags/selection affordance and old layout semantics | Dashboard, LibraryView |
| Library | Open paper | Card/navigate to reader | Opens Reader in dialog | ENV-GATED | DSH runtime opened 25-page paper | Verify restore after import | Reader routing/controller |
| Library | Search suggestions/direct open | Searches paper title and selects suggested direct target | Filters current list by title **and author** | WRONG | L24–L27 | Port old suggestion/open behavior rather than a different filter semantics | Dashboard, LibraryView |
| Library | Project cards/filter | Project view and project association | Project cards filter only | PARTIAL | `LibraryView.tsx:22-28,57` | Project management semantics missing | Dashboard, LibraryView |
| Library | Create project | Create title/color/record | No action or repository mutation | MISSING | L28–L34 | Add native local project creation | projects API, native repository |
| Library | Rename/delete project | Mutate project record | No action | MISSING | L29–L34 | Add recoverable/confirmed mutations | legacy API, native repository |
| Library | Move papers / batch selection | Select cards, move/add project | No selection/move | MISSING | L41–L43, L64–L68 | Restore selection and move workflow | Dashboard, LibraryView |
| Library | Delete paper | Per-paper data mutation | No delete action | MISSING | `backend/app/api/papers/[id]/route.ts` | Add native delete with normal recovery behavior | paper route, native repository |
| Library | Edit paper metadata | Visible old Dashboard editor changes title, authors and project only | Native is display-only | MISSING | L40, L54–L57 | Restore title/authors/project edit, preview and cancel; do not infer journal/year/tags/abstract UI from API fields | Dashboard, native domain |
| Library | Empty/loading/error | Distinct load/error/empty states and retry | Native has all three | ENV-GATED | `LibraryView.tsx:50-60` | Pair runtime state QA | LibraryView |
| Reader | Open/back | Open target paper, return to dashboard | Open local paper, return to Library | PARTIAL | old `Reader.tsx`; native `ReaderView.tsx:39-50` | Correct destination follows native shell but retain old position semantics | ReaderView |
| Reader | PDF render | Continuous document viewer with text layer | All pages render continuously with a .5-threshold page observer | ENV-GATED | old `components/reader/PDFViewer.tsx:170-198,675-719`; native `PDFViewer.tsx:57-82` | Runtime-test long scroll, page ownership and observer loops | both PDFViewer files |
| Reader | Loading/error | PDF loading/error affordances | Basic loading/error text | PARTIAL | native `PDFViewer.tsx:34-38`, `ReaderView.tsx:39-40` | Match old copy, retry and state layout | PDF viewers |
| Reader | Previous/next | Reader state controls where wired | Buttons work and persist page | ENV-GATED | `ReaderView.tsx:50`; DSH page 12/25 | Paired runtime keyboard/control QA | ReaderView/controller |
| Reader | Jump page | No rendered direct page input; translated/original panels use jump events | Previous/next scroll the requested page into view | PARTIAL | old `PDFViewer.tsx:155-167,457-475`; native `PDFViewer.tsx:52-56` | Restore source-specific cross-panel page synchronization, not an invented input | Reader |
| Reader | Zoom | Old range 0.5–3.0 and UI controls | Native .6–2.4 steps of .2 | WRONG | native `ReaderView.tsx:50` | Restore old bounds/steps and visual value semantics | ReaderView |
| Reader | Fit/reset | Dead legacy helper; no rendered control | No control | LEGACY-ONLY | old `PDFViewer.tsx:155-167` | Do not invent UI | PDFViewer |
| Reader | Download | No rendered original-PDF download control | No control | LEGACY-ONLY | legacy PDF viewer JSX | Translated artifact download remains a separate real contract | PDF viewers |
| Reader | Reader workspace minimize | Right workspace can minimize | No minimize state | MISSING | `pages/Reader.tsx:496-535` | Add dock/workspace collapse behavior | Reader, ReaderView |
| Reader | Workspace fullscreen | Right panel expands and restores | No fullscreen | MISSING | `pages/Reader.tsx:496-535` | Add panel fullscreen transition | Reader, ReaderView |
| Reader | Splitter | Resizable PDF/right panes | Native splitter works | ENV-GATED | native `ResizableSplitter.tsx`; DSH evidence | Verify min/max and persistence | splitter |
| Dock | Four modes and active mode | Translate, Notes, Assistant, Vision | Same four icons/mode state | PARTIAL | `pages/Reader.tsx:512-535`; native feature host | Native Vision is placeholder; state/copy need paired audit | FeaturePanelHost |
| Selection | Capture text | Text selection feeds contextual actions | Captures text/range rects on mouse-up | ENV-GATED | `PDFViewer.tsx:22-32` | Test multi-line, cross-page, dismiss lifecycle | PDFViewer |
| Selection | Anchored toolbar | Floating toolbar near selection | Rebuilt fixed anchored toolbar without old arrow/outside-click timing | PARTIAL | old `PDFViewer.tsx`; native `ReaderView.tsx:51` | Reconcile exact pane-local geometry and lifecycle | ReaderView |
| Selection | Highlight colors | Yellow/red/cyan selection/highlight choices | All three actions implemented, awaiting UI selection evidence | ENV-GATED | legacy controls; native `ReaderView.tsx` | Real text selection/toggle test at two zoom levels | ReaderView |
| Selection | Underline/erase/toggle | Toolbar provides underline and eraser/toggle | Type-aware underline, overlap toggle and eraser implemented, awaiting UI evidence | ENV-GATED | legacy controls; native Reader/domain | Real selection and restart test | Reader/PDFViewer |
| Selection | Copy/close | Toolbar copies text and dismisses | Clipboard fallback, close and Escape implemented, awaiting UI evidence | ENV-GATED | legacy toolbar; native Reader | Test browser permission/focus behavior | ReaderView |
| Selection | Quote to notes | Selection creates a page-linked quote in Notes | Native switches to Notes with quote | PARTIAL | `ReaderView.tsx:48`; `NotesPanel.tsx:16-19` | Retain old card/editor/autosave behavior | NotesPanel |
| Highlight | Persist normalized rects | Persist selection, color, type and position | Local normalized rects/color/type persist | PARTIAL | native `domain.ts:50-67`, `nativeAnnotationDataSource.ts`, `ReaderView.tsx:50-67` | Add failure rollback/state and translated-source namespace | annotations |
| Highlight | Render at zoom/reopen | Overlay follows PDF geometry | Percentage overlay reloads by page | ENV-GATED | `PDFViewer.tsx:37` | Verify through real selection/restart | PDFViewer/repository |
| Highlight | Edit/delete/hover | Existing highlight actions and relationship to selection | No UI for edit/delete/hover | MISSING | legacy highlights API; native view | Add CRUD UI and focus behavior | highlights routes, ReaderView |
| Notes | List/create/select | Per-paper notes, cards and timestamps | Per-paper list/new/select | PARTIAL | `NotesPanel.tsx:14-32` | Missing timestamp/card presentation and old order | Notes panels |
| Notes | Rich editor toolbar | Tiptap formatting/link/color/highlight | Plain textarea | WRONG | `NoteEditorToolbar.tsx`; native `NotesPanel.tsx:6,34` | Port/adapt product editor semantics without HTML persistence loss | notes components |
| Notes | Autosave | Debounced/autosaved editor state | Explicit Save only | WRONG | `InspirationNotesPanel.tsx`; native `NotesPanel.tsx:22-28` | Restore autosave/status/error behavior | NotesPanel |
| Notes | Quote block | Page/text linked quote rendered as block | Plain `> quote`, basic quote display | PARTIAL | `PdfQuoteBlock.tsx`; native `NotesPanel.tsx:18,35` | Match quote card/navigation | NotesPanel |
| Notes | Delete | Selection mode plus two-step batch confirmation | Native immediately deletes only the active note | WRONG | R60–R62, especially R61 | Restore selection, confirmation, batch delete and cancel semantics | NotesPanel/repository |
| Notes | Export / editor keyboard | Old editor has formatting/keyboard lifecycle | No equivalent | MISSING | `InspirationNotesPanel.tsx`, toolbar | Port supported old actions | Notes panels |
| History | Restore page and zoom | No legacy restore implementation found; Native adds local restore | Native repository writes/loads position | NATIVE-ONLY / EXCLUDED | Reader audit contract; DSH opened P12/25 | Keep as a Native enhancement and runtime-test restart; it is not an old-Web parity row | controller/repository |
| History | Reading event history | No visible legacy history panel/action found | Native records open/save events | NATIVE-ONLY / EXCLUDED | Reader audit exclusions | Do not invent a visible history UI under parity scope | annotations/repository |
| Assistant | Welcome/suggested prompts | StudyAssistant has welcome and prompt affordances | Only selection explanation preset | PARTIAL | `ReaderPanels.tsx:109+`; `AssistantPanel.tsx:25-30` | Port starter prompts and empty state | AssistantPanel |
| Assistant | Composer/Enter/stop | Multi-line composer, send/stop states | Basic form/send/stop | PARTIAL | both panels | Match keyboard, disabled, scroll/focus behavior | AssistantPanel |
| Assistant | Context | Legacy API has paper retrieval/session context | Current page and selection only | PARTIAL | backend `ai-assistant`; `PaperContextBuilder.ts` | Build full-paper context locally, then submit only through DSH AI | assistant runtime |
| Assistant | Markdown/math | Markdown renderer/formula handling | Literal paragraph only | WRONG | `MarkdownRenderer.tsx`; `AssistantPanel.tsx:34-35` | Port safe Markdown/GFM/math rendering | AssistantPanel |
| Assistant | Per-paper session list/history | Create/reopen/delete chat sessions and messages | In-memory messages only | MISSING | `backend/app/api/ai-chat-sessions/*`; `AssistantPanel.tsx:6` | Add native durable conversation/session contract or explicit native decision | assistant domain/repository |
| Assistant | Streaming isolation | Response attached to submitted turn | Turn-correlated adapter implemented; live request not run | ENV-GATED | `client/dshTurn.ts` | Verify unrelated history/queue and cancel in a dedicated session | dshTurn |
| Assistant | Error/scroll | Error and scroll lifecycle | Basic error text; no robust scroll/history | PARTIAL | AssistantPanel | Match legacy states | AssistantPanel |
| Translation | Selection translation | Legacy toolbar has no translation action | Native extra action | NATIVE-ONLY / EXCLUDED | Reader audit exclusion; services audit correction 3 | Retain only as an explicitly separate enhancement; it does not alter parity counts | TranslationPanel |
| Translation | Current page translation | Legacy bilingual panel/page sync | Native extracts page text and translates | PARTIAL | `ReaderPanels.tsx:1085+`; `TranslationPanel.tsx:16-36` | Source/layout/progress and retranslate semantics differ | translation modules |
| Translation | Bilingual view | Source/translation side-by-side, page sync | Stacked result in dock | PARTIAL | BilingualPanel; TranslationPanel | Port split/layout/page controls | TranslationPanel |
| Translation | Whole-document request/progress/cancel/result | Legacy task → polling/artifact/cancel | Explicit unavailable, submits nothing | MISSING | S26–S39; `TranslationPanel.tsx:37-39` | Generate all translated text through DSH; use only local non-AI PDF extraction/layout/assembly and managed assets | translation controller/native bridge |
| Translation | Retry/retranslate | Retry task/page appropriately | Cache lookup can return stale translation | WRONG | `TranslationPanel.tsx:33`; translation controller | Force new run and correct cache lifecycle | controller/pageStore |
| Translation | Error/cancel | Status/progress/error/cancel state | Turn-correlated cancellation avoids caching partial text; live request not run | ENV-GATED | `client/dshTurn.ts`, translation controller | Verify in dedicated DSH translation session | translation modules |
| Vision | Construction placeholder | Legacy has a styled construction panel plus fullscreen/minimize and an inert subscription button | Native has only a generic placeholder | PARTIAL aggregate | S41–S43 | Port presentation and workspace controls only; do not invent visualization generation | Vision panel |
| Metadata | Dashboard paper title/authors/project editor | Visible legacy editor covers title, authors and project; broader API metadata is not a visible Reader action | Native card is display-only | MISSING | L40, L54–L57; Reader audit exclusions | Restore the evidenced Dashboard editor only; do not count abstract/journal/tags without a legacy UI entry | domain/repository |
| Accessibility | Buttons/labels/focus | Semantic legacy controls | Native uses real buttons and selected dock checkbox state | ENV-GATED | Native runtime AX tree | Audit focus/Escape/ARIA after UI port | native views |

## UI structure matrix

| Component | Old structure | Native structure | Status |
|---|---|---|---|
| Product shell | Router → Dashboard/Reader full page | DSH sidebar toggle → dialog → Library/Reader | HOST DEVIATION ONLY; inner product remains 1:1 target |
| Reader | Toolbar → PDF main pane + splitter → active workspace + right mode rail | Global toolbar → continuous PDF + splitter → feature host + dock | PARTIAL |
| Selection | PDF text selection → pane-local measured eight-action toolbar with arrow | Viewport-fixed eight-action toolbar without measured pane clamp/arrow | PARTIAL |
| Notes | Feature workspace → note cards + rich editor/toolbar/quote blocks | Feature workspace → buttons/list + input/textarea + Save | WRONG |
| Translation | Bilingual workspace with page synchronization/task state | Dock panel with current-page source/result and no document route | PARTIAL |
| Assistant | Assistant workspace with message/session behavior | In-memory panel in dock | PARTIAL |

## Interaction matrix

| Interaction | Old result | Native result | Status |
|---|---|---|---|
| Select PDF text | Floating toolbar: highlight/underline/erase/quote/copy/close | All actions exist; geometry, arrow, outside-click and copied-toast differ | PARTIAL |
| Quote selection | Note editor opens with linked quote | Notes dock opens and pre-fills a plain quote | PARTIAL |
| Ask assistant | Paper-aware session message streams in correct chat | Turn-correlated DSH-only request; current-page context and no durable PaperViz history | PARTIAL |
| Translate document | Submit task, poll progress, cancel/retrieve result | `DOCUMENT_SERVICE_UNAVAILABLE` | MISSING |
| Reopen paper | No legacy position-restore contract found | Native local restoration enhancement | NATIVE-ONLY / EXCLUDED |

## Architecture Difference

- Old Web used routes, Supabase/R2 and remote task services; Native uses a DSH
  dialog, managed local assets and `paperviz_native` records. The replacement
  may change transport and storage, never the observable product contract.
- DSH is the sole text-generation/translation runtime. Native may use only
  bundled local non-AI PDF validation, extraction, geometry, rendering,
  reconstruction and asset persistence around DSH output.
- Account/auth/quota removal is intentionally bounded to L09–L16, L69–L73,
  S25 and S40; it does not remove projects, notices, feedback or Reader tools.

## Missing Features

- Library project/paper management, trash and organization: L28–L34,
  L40–L43 and L54–L68.
- Reader workspace and rich Notes actions: R17–R19, R37, R41, R43, R46–R60,
  R62 and R64–R70.
- Durable Assistant sessions/context/rendering: S01–S11, S16–S21 and S23–S24.
- Whole-document translation lifecycle: S26–S39.

## Wrong Semantics

- Library search and project ordering differ from old behavior: L24 and L38.
- Reader zoom/layout and Notes list/save/delete/quote semantics conflict with
  the old contract: R07–R10, R22, R38–R39, R44–R45, R61, R65 and R68.
- Assistant paper ownership/context/rendering and translated-PDF behavior are
  conflicting implementations: S05, S13, S19 and S33.

## Visual Fidelity Gaps

- Library header, project workspace, cards, skeleton/empty/error composition
  and dialogs lack paired equivalent screenshots.
- Reader pane toolbar, splitter, dock icons/tooltips, selection arrow/clamp,
  copied toast and outside-click timing remain visibly unresolved.
- Notes rich editor/cards, Assistant session/message hierarchy, bilingual task
  states and Vision construction presentation remain structurally different.
- Numeric fidelity scoring is withheld until equal-size, same-state screenshot
  and computed-style ballots exist.

## Persistence and runtime matrices

### Runtime evidence ballot

Every row below records exactly what was observed. `OBSERVED` confirms only
that action/state in one runtime; it is not a parity `PASS`. A parity ballot
requires the same fixture, state and action in both runtimes.

| Evidence ID | Runtime / state | Action and observed result | Screenshot | Related ledger IDs | Ballot |
|---|---|---|---|---|---|
| RT-L01 | Legacy `127.0.0.1:3000`, public | Loaded Landing; hero/navigation rendered | [legacy Landing](artifacts/parity/r0-runtime-legacy-landing.png) | L01–L08 | OBSERVED, unpaired |
| RT-L02 | Legacy, public | Activated `开始阅读`; Login rendered | [legacy Login](artifacts/parity/r0-runtime-legacy-login.png) | L10–L16 | OBSERVED, intentional-removal reference |
| RT-L03 | Legacy, authenticated Dashboard | Opened new-paper action; upload/title/authors/project modal rendered | [legacy upload modal](artifacts/parity/r0-runtime-legacy-upload-modal.png) | L44–L52 | OBSERVED, unpaired |
| RT-N01 | Native DSH host `127.0.0.1:31815` | Opened PaperViz; one local paper card rendered | [native Library](artifacts/parity/r0-runtime-native-library.png) | L17, L20, L39 | OBSERVED, unpaired |
| RT-N02 | Native DSH host | Entered a no-match query; empty filtered shelf rendered | [native search-empty](artifacts/parity/r0-runtime-native-search-empty.png) | L24–L27 | OBSERVED and confirms semantic mismatch |
| RT-N03 | Native DSH host, paper page 2/25 | Opened Notes; plain title/content fields and manual Save rendered | [native Notes](artifacts/parity/r0-runtime-native-notes.png) | R38–R69 | OBSERVED and confirms partial/wrong structure |
| RT-N04 | Native DSH host, Assistant | Submitted sentinel prompt; DSH returned `PAPERVIZ_DSH_RUNTIME_OK`, while card still displayed `生成中` | [native DSH Assistant](artifacts/parity/r0-runtime-native-ai-dsh.png) | S12, S14–S15 | OBSERVED pre-R1 checkpoint; turn isolation/correct terminal state still unpaired |
| RT-N05 | Native DSH host, Translation | Started current-page translation; whole-document section displayed `DOCUMENT_SERVICE_UNAVAILABLE` and no document task was submitted | [native translation unavailable](artifacts/parity/r0-runtime-native-translation-stuck.png) | S26–S39 | OBSERVED MISSING document route |

Action results are embedded in this table because no separate machine log was
retained for R0. Future ballots must store screenshot plus action log/result ID
before any row can move to PASS.

| Data | Old Web | Native | Status |
|---|---|---|---|
| Identity/profile/quota | Supabase + backend | Removed | INTENTIONALLY-REMOVED |
| Papers/projects | Supabase/R2/API mutations | Local assets and `paperviz_native`; project mutations absent | PARTIAL |
| Reader position | No legacy restore/history UI found | `reader_positions` local enhancement | NATIVE-ONLY / EXCLUDED |
| Highlights | API/Supabase position data | Local normalized rect records | PARTIAL |
| Notes | API/Supabase rich-content records | Local plain text records | WRONG |
| Chat sessions/messages | API/Supabase | In-memory only | MISSING |
| Page translations | Legacy backend records | Local page cache fed only by DSH AI | PARTIAL |
| Whole-document translations | Legacy remote artifact pipeline (historical evidence only) | No Native lifecycle; target is DSH text generation plus local non-AI PDF assembly | MISSING |

### Persistence/source mapping

| Record/boundary | Old-Web source of truth | Native source/adapter | Required parity decision |
|---|---|---|---|
| Papers/projects | `types.ts`, `lib/api.ts`, paper/project routes, Supabase tables | `native/domain.ts`, `native/repository.ts`, `native/http.ts`, `libraryDataSource.ts` | Keep local storage; add mutation, trash and referential behavior |
| Managed PDF | upload routes, R2 helpers, paper URL | repository staging/signature check/managed asset URL | Technical replacement allowed; import UI/states stay 1:1 |
| Reader position/history | Reader state; no old visible history UI | `reader_positions`, `reading_history`, reader controller | Native enhancement, excluded from old action count |
| Highlights | highlight routes/table, `position_data`, `source` | local highlight schema and annotation adapter | Preserve type/color/rects; add original/translated namespace |
| Notes/quotes | notes routes, Tiptap HTML, `PdfQuoteBlock` attributes | plain text plus one quote pair | Restore rich multi-quote round-trip/autosave |
| Assistant | chat routes/tables and retrieval contract | transient messages plus DSH session adapter | Local PaperViz history/context; AI generation only through DSH |
| Page translation | old bilingual/document contract | page store/controller plus DSH turn runtime | Native enhancement, not document-parity evidence |
| Document translation | legacy task/routes/artifact lifecycle | no Native task/asset adapter | Restore lifecycle with DSH-only text generation and bundled local non-AI PDF processing |
| Identity/quota/billing | Supabase profile/tier/quota | removed | Removal is confined to account concerns |

## Component contracts requiring R1 work

### Native selection toolbar

**Location:** `packages/dsh-client-ui-paperviz/src/reader/ReaderView.tsx`.
**Inputs/state:** current range text and normalized rectangles; page/zoom; active
selection. **Actions:** create colored highlight, underline, erase/toggle,
quote, copy and close. **Visual states:** hidden, anchored visible, hover,
disabled, dismissal and copied feedback. **Persistence:** create/delete highlight records;
quote links note and page. **Keyboard/lifecycle:** Escape dismisses; page/zoom
changes clear/re-anchor safely. Current source implements all eight action
families and persistent color/type, but still lacks the old measured pane-local
clamp/arrow, outside-click timing, copied toast, tolerance-equivalent erase and
recoverable mutation failures. It remains PARTIAL/ENV-GATED, not PASS.

### Native notes workspace

**Location:** `packages/dsh-client-ui-paperviz/src/reader/NotesPanel.tsx`.
**Inputs/state:** paper, selected note, quote link, draft/edit/save/error.
**Actions:** create/select/edit/delete and quote navigation; rich toolbar
actions supported by old UI. **Visual states:** empty, loading, selected,
autosaving, saved, error. **Persistence:** durable local note record with
quote/page. **Keyboard:** editor shortcuts and focus remain intact. Current
plain text/manual-save behavior deliberately diverges and must be replaced or
adapted without changing old semantics.

### Native assistant

**Location:** `assistant/AssistantPanel.tsx`, `assistant/dshRuntime.ts`,
`client/dshTurn.ts`.
**Inputs/state:** paper identity/content, selected text, selected DSH session,
messages, active request. **Actions:** suggested prompt, send, stop, scroll and
reopen session. **Outputs:** Markdown/math answer attached only to its created
turn. **Persistence:** conversation/session history should survive panel
reopen according to the old product contract. The current DSH-only adapter now
isolates the submitted turn in source, but durable per-paper history,
full-document local context, Markdown/math, model-mode UI and live queue/cancel
proof remain absent. No external AI service is an acceptable implementation.

### Native library/project workspace

**Locations:** `library/LibraryView.tsx`, `library/controller.ts`,
`client/libraryDataSource.ts`, `native/repository.ts`, `native/http.ts`.
**Inputs/state:** local papers/projects, search focus/query, active project,
selection mode, import/edit/move/trash dialogs and confirmation state.
**Actions:** search suggestion/open, create/edit/delete projects, import with
metadata/project, paper edit, select/move, reversible trash/restore/permanent
delete. **Persistence:** managed PDF assets plus local records with referential
project semantics. Current source supports load/refresh/direct import/open and
read-only project filtering; the mutation/dialog contracts are P1 gaps.

### Whole-document translation

**Locations:** old `components/reader/ReaderPanels.tsx` and translation routes
(historical contract only); Native `translation/*`.
**Contract:** start, queued/downloading/translating/uploading progress,
automatic retry count, cancel, retry, reopen result, synchronized translated
PDF, zoom, annotations and download. The Native page/selection translator is a
separate DSH-AI feature and cannot substitute for this contract. DSH must
generate every translated string. A bundled local bridge may only extract,
position, assemble and store PDF content without AI inference. Current document
route is truthfully unavailable and therefore MISSING.

## Prioritized R1/R2 backlog

### P0

1. Finish and prove the full text-selection/highlight lifecycle (R23–R36): exact
   pane-local geometry/arrow/outside-click/toast/tolerance/failure states plus a
   two-zoom restart-safe persistence test.
2. Restore whole-document translation S26–S39 start/progress/cancel/retry/result and
   translated-PDF viewing through managed assets. All translated text must be
   produced by DSH; only bundled local non-AI PDF mechanics may extract and
   reconstruct the artifact.
3. Runtime-prove DSH turn ownership under pre-existing events, queued unrelated
   work, cancellation and cache failure before promoting it from ENV-GATED.

## R1 target parity contract — DSH turn ownership

**Old behavior:** a user action owns one assistant/translation request; streamed
text, terminal state and cancellation apply only to that request. A cancelled
translation must never become a successful cached page result.

**Native current before R1:** both runtimes replayed pre-existing events before
their prompt and treated any later `turn/end` as completion. That could attach
another DSH turn's response and persist a cancelled partial translation.

**R1 change:** shared `client/dshTurn.ts` starts a documented submission echo,
matches the resulting durable `user/message` to its exact prompt, derives its
own `turn/start`, and accepts chunks/messages and terminal state only for that
turn. Interrupted turns reject with a typed cancellation error; the Assistant
renders `interrupted` and Translation enters `cancelled` without caching its
partial text. Cache-read failures now enter a visible error state instead of
escaping before `try/catch`.

**Files:** `src/client/dshTurn.ts`, `src/assistant/dshRuntime.ts`,
`src/assistant/AssistantPanel.tsx`, `src/translation/dshRuntime.ts`, and
`src/translation/controller.ts`.

**Architecture constraint:** this DSH session adapter is the only permitted AI
execution boundary. Retrieval, indexing and persistence may be local, but no
alternate model/provider transport may be added.

**Risk / remaining gap:** the DSH API contract has been compiled against its
installed declarations, but a real request would write an AI prompt into the
currently selected user session. No such non-user-initiated request was sent,
so runtime response/cancel evidence remains ENV-GATED.

## R1 target parity contract — continuous PDF reading

**Old behavior:** the original Reader renders every PDF page in a vertically
scrolling document with 16px separation. An intersection observer updates the
current page as the reader scrolls; selected ranges and annotations belong to
their actual page. The audited Native checkpoint now renders all pages and
loads all paper highlights, but runtime evidence is still gated.

**Target:** verify the all-page scroll surface and .5-threshold observer in the
real host, confirm previous/next scrolling and persistence do not loop, and
prove page-local selection/highlights on a multi-page document.

**Files:** `src/reader/PDFViewer.tsx`, `src/reader/ReaderView.tsx`,
`src/client/nativeAnnotationDataSource.ts`, and `src/reader/ReaderView.module.css`.

**Risk:** large PDFs use more memory than one-page mode; observer-triggered
position writes must not cause scroll loops. Runtime validation will use the
existing 25-page local paper.

### R1 Reader/Selection P0 acceptance contract (2026-09-12)

The implementation checkpoint for this product area is governed by the
following testable invariants:

1. **Annotation ownership:** overlap, matching-toggle and erase candidates must
   match both the open `paperId` and the immutable selected page. Rectangle
   overlap uses the legacy 2% page-normalized tolerance, but that tolerance may
   never bridge papers or pages.
2. **Restore before observation:** after a document loads, a persisted page is
   clamped to the actual page count and scrolled into view before observer
   callbacks may change or persist the page. Initial page-one visibility must
   not overwrite a saved later page.
3. **Page-addressed text:** extracted text is cached by page number. Assistant
   and current-page Translation receive `textByPage[currentPage]`, including
   when the text layer finishes after the scroll/page transition; text from a
   previous page is never relabelled as the new page.
4. **One scroll owner:** an observer-originated page update is not converted
   into a new programmatic scroll. Previous/next, restored position, quote/page
   jumps and zoom anchoring temporarily own scrolling until the target page is
   visible (or a bounded guard expires), preventing feedback jumps while still
   allowing an interrupted manual scroll to take over.
5. **Continuous but bounded rendering:** every page keeps a stable place in one
   continuous 16px-gap document, while only pages near the viewport mount a
   canvas/text layer. Far pages use measured PDF viewport placeholders, so a
   zoom change does not synchronously recreate every canvas in a 25-page paper.
6. **Stable controls/persistence:** zoom remains persisted by the existing
   Native reader-position repository and follows the old Web bounds and step:
   0.5 through 3.0 in increments of 0.2.

Source verification must include a runnable contract harness for annotation
ownership/overlap and programmatic-scroll arbitration, plus Native typecheck
and bundle. Runtime visual/restart evidence remains required before promoting
the corresponding ENV-GATED ledger rows to PASS.

**Corrective checkpoint after Reader acceptance failure:** programmatic scroll
ownership now has an explicit seeking→settling handoff: observing the requested
target records it as the reported page and retains a bounded guard so an
adjacent observer entry cannot immediately replace it. Highlight loads and all
PDF text/measurement callbacks carry paper/document generation identity;
stale work is discarded on paper change or unmount. Page dimensions are
applied progressively while preserving the current page's scroll anchor.
Selection is cleared on paper/page/zoom/viewport-scroll transitions. Its
toolbar is measured and clamped inside the PDF pane with the legacy arrow and
outside-click protection. Clipboard denial falls back to `execCommand` and
shows a 1.5-second success toast. Annotation mutations expose errors and reload
repository truth after success, failure, or partial erase failure.

**Second Gate correction:** the client bundle now injects react-pdf's official
`TextLayer.css` and `AnnotationLayer.css`; this is required for selectable text
geometry and annotation hit areas in the real DSH host. Page buttons address
the actual PDF viewport with `scrollTo`, while both IntersectionObserver and a
DOM-metric scroll fallback update the header. Highlight GETs use a monotonic
request sequence and mutations remain disabled until repository truth is
known; refresh returns an explicit result, so failed reconciliation cannot
silently close the toolbar. The Reader workspace is keyed by `paperId` and
Assistant, Translation and Notes discard/cancel stale paper-owned work.

## R1 target parity contract — selection and highlights

**Old behavior:** selecting three or more characters in the original PDF
opens a warm anchored toolbar above the selection (or below at the top edge).
It contains yellow `#ffeb3b`, red `#ff1744` and cyan `#00e5ff` highlights; a
red underline; eraser; quote; copy; and close. Repeating a matching
type/colour on an overlapping selection removes it. Eraser removes every
overlapping annotation. The menu closes on explicit close and selection
clearing. Annotation geometry is page-local and survives zoom.

**Native current before R1:** a bottom-fixed two-button strip created only a
fixed yellow highlight or a quote. It had no annotation type, colors, erase,
copy, close or geometry toggle.

**R1 change:** native highlight records now carry `highlight` or `underline`
with a backwards-compatible default. The PDF renderer projects either a
multiply highlight or a 2px underline. Native Reader captures a toolbar anchor,
uses the old three colors, implements matching-overlap toggle, eraser, quote,
copy (including an `execCommand` fallback), close and Escape. Quote now carries
the immutable page that was selected rather than inferring it after a page
change. The toolbar is panel-scoped and positioned relative to selection.

**Files:** `src/native/domain.ts`, `src/native/repository.ts`,
`src/native/http.ts`, `src/client/nativeAnnotationDataSource.ts`,
`src/reader/PDFViewer.tsx`, `src/reader/ReaderView.tsx`,
`src/reader/NotesPanel.tsx`, `src/reader/FeaturePanelHost.tsx`, and
`src/reader/ReaderView.module.css`.

**Risk / remaining gap:** selection must be tested in the rebuilt DSH host at
two zoom levels and across a restart. The original has a pane-local arrow and
outside-click timing that still needs exact visual reconciliation. Do not mark
this feature PASS until that evidence exists.

### P1

1. Runtime-prove continuous reading, then restore old zoom bounds, transient
   page indicator and workspace minimize/fullscreen. Document cross-panel sync
   remains in the P0 S26–S39 translation contract.
2. Port/adapt rich autosaving Notes semantics, quote cards and editor keyboard
   behavior to local records.
3. Add library project CRUD, paper move/delete, metadata editing and old search
   semantics.
4. Restore assistant Markdown/math, suggested prompts, durable per-paper chat
   sessions/history and locally built full-paper context; submit exclusively
   through DSH AI.
5. Reconcile the Native-only selected/current-page translation enhancement and
   cache retranslate semantics without treating it as document parity.

### P2

1. Match typography, spacing, icons, tooltips, hover/focus/motion and
   empty/loading/error copy against paired screenshots.
2. Restore source-backed product orientation/legal, feedback and applicable
   product notices unless an explicit removal decision is recorded.

### P3

1. Pixel-level scrollbar, animation and icon-offset reconciliation after P0/P1
   behavior passes.

## UI fidelity baseline

No numeric UI score is assigned before paired, equal-size, same-state legacy
and Native screenshots plus computed-style comparison exist. R0 only records
directional gaps: Library hierarchy/cards, Reader toolbar/panes, selection
geometry, rich Notes, Assistant sessions/rendering, bilingual layout, icons,
motion and state copy. The earlier 1–5 component numbers and `2.3/5` aggregate
were unsupported and are withdrawn; they are not acceptance evidence.

## Done-when acceptance contracts

- **Library (L17–L68):** same fixture proves suggestion/open semantics,
  project create/edit/delete/order, import draft/progress/retry, metadata edit,
  selection/move/add, reversible trash/restore/permanent delete, reload and
  restart persistence. Equivalent legacy/Native screenshots cover normal,
  empty, loading, error, project and dialog states; every controlling row is
  PASS or has an explicitly approved host deviation.
- **Notes (R38–R69):** list/editor navigation, rich marks/link/color/highlight,
  title focus, one-second autosave with visible saving/saved/error, reload-safe
  HTML/quote round trip, quote append/jump/delete, batch management and PDF
  export pass keyboard, persistence and failure tests. Same-state screenshots
  verify the legacy card/editor/toolbar hierarchy.
- **Assistant (S01–S24):** per-paper index readiness, durable session
  create/open/delete/reload, full-document local context, suggested/empty
  state, Markdown/math, scroll/focus and terminal error/cancel states match the
  legacy contract. Each submitted prompt is correlated to its own DSH turn;
  unrelated history/queued turns cannot complete it. Network inspection shows
  no AI transport except DSH.
- **Whole-document translation (S26–S39):** a disposable multi-page PDF reaches
  start→progress→result; cancel, retry, remount/reopen, synchronized page/zoom,
  translated annotation namespace and download are exercised. Every translated
  string is produced through a correlated DSH turn; local non-AI processing
  reconstructs the PDF and managed asset. Cancellation cannot cache or publish
  partial output, and network inspection shows no remote AI/service dependency.

## R0 completion gate

**Inventory completeness: PASS for the declared source boundary.** The three
stable-ID ledgers contain 199 unique action rows and mechanically reconcile to
the manifest/status totals. Backend routes and migrations trace those actions
without being counted again. This gate means the recovery backlog is bounded;
it does not mean any feature has runtime parity.

**Runtime parity: OPEN.** No action row is PASS because no row has a complete
same-fixture, same-state legacy/Native ballot. RT-L01–RT-N05 are traceable
one-sided observations only. Paired legacy Reader capture, document lifecycle,
selected-text/restart recordings, Assistant queue/cancel isolation and visual
computed-style comparisons remain required. Each R1/R2 change may update a
ledger status only with linked direct evidence.

The old-Web tracked diff noted in the evidence boundary is pre-existing task
state and still needs semantic restoration. R0 documentation completion does
not certify that checkout as clean or unchanged.
