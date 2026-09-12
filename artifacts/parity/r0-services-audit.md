# R0 — AI, Translation, Vision and service parity audit

Source audit, 2026-09-08. No product source edited. All paths below are relative to `/Applications/paperviz`. `N/` means `packages/dsh-client-ui-paperviz/src/`. No applicable repository AGENTS.md was found. Historical worklog, rebuild matrix, fidelity audit and design rules were consulted as secondary evidence. This artifact makes no runtime PASS claims; source-equivalent but unexercised paths are ENV-GATED. Runtime oracle capture belongs to the root audit. Service availability does not excuse a source-visible missing Native adapter.

Native architecture red line: DSH is the only permitted AI/text-generation runtime. Legacy model routes, remote translation services, specialist AI processes and AI sidecars are historical evidence only and must not be connected. Bundled local processing may validate, extract, rasterize, position and assemble PDF data, but it must remain non-AI; all generated or translated text must come from a correlated DSH turn.

## Critical corrections to the historical baseline

1. Legacy `VisionPanel` is a construction placeholder, not a working diagram/illustration generator (`components/reader/ReaderPanels.tsx:1500`). Its subscription button has no handler. Mermaid editing and generated research illustrations must not be invented as implemented legacy capabilities from the historical matrix.
2. Legacy BilingualPanel starts a whole PDF translation (`ReaderPanels.tsx:1206`, `translatePaper(paperId, 'mono')`) and displays a translated PDF with preserved layout. Native page text translation is useful, but is not equivalent.
3. The actual legacy selection toolbar contains three highlight colors, underline, erase, original-only quote, copy and close (`components/reader/PDFViewer.tsx:749`). It does not contain quick/page/selection translation buttons. Native quick/page translation is an enhancement, excluded from the old-capability count.
4. Legacy assistant fetches full-paper content and conversation history (`backend/app/api/ai-assistant/route.ts:176,218`). Native supplies only current-page/selection text, capped at 12,000 characters (`N/assistant/PaperContextBuilder.ts:26,41`). Calling that full-paper parity is WRONG.

## Action-level matrix

The IDs in this table are the capability count unit. Backend inventory below traces these rows and must not be counted a second time. Priority describes the gap; `—` means no source-visible gap established.

| ID | Area/action | Old Web contract/evidence | Native current/evidence | Status | Gap / target | Priority / files |
|---|---|---|---|---|---|---|
| S01 | AI initial parse check | Fetch paper parse state before choosing index/list/chat, ReaderPanels:145 | Opens composer immediately, N/assistant/AssistantPanel:31 | MISSING | Restore readiness/index state over Native extraction | P1; assistant panel, extraction service |
| S02 | Build academic index | Explicit start/rebuild button triggers ETL, ReaderPanels:168,698 | No index operation | MISSING | PDF extraction and full document context preparation | P1; Native service/domain |
| S03 | Index progress / failure / retry | Poll 3s, progress bar, failure retry, ReaderPanels:182,705 | No index states | MISSING | Persist and display task lifecycle | P1; assistant panel/service |
| S04 | Assistant list loading and empty state | List with loading and new-chat action, ReaderPanels:389,730,807 | Empty message array and composer | MISSING | Port list/empty/loading view | P1; assistant panel |
| S05 | Create paper chat | New chat view; first send creates paper session, ReaderPanels:422,535 | Transient array using globally current DSH session | WRONG | Own per-paper chat identity and durable transcript | P1; assistant domain/repository |
| S06 | Open prior paper chat | Fetch ordered messages by session ID, ReaderPanels:429 | No list or fetch | MISSING | Restore list→chat and messages | P1; assistant panel/repository |
| S07 | Return to chat list | Back control, ReaderPanels:879 | No chat/list distinction | MISSING | Port navigation | P1; assistant panel |
| S08 | Select chats | Selection mode, toggle selected cards, ReaderPanels:467,769 | Absent | MISSING | Port selection state | P1; assistant panel |
| S09 | Confirm batch delete | Two-step confirmation, delete IDs and reset active view, ReaderPanels:475 | Absent | MISSING | Delete owned chat records/messages | P1; assistant repository/panel |
| S10 | Cancel chat selection | Clears selection/confirmation, ReaderPanels:756 | Absent | MISSING | Port cancel state | P2; assistant panel |
| S11 | Parsed-paper greeting | Greeting on new empty chat, ReaderPanels:225 | None | MISSING | Restore exact greeting with truthful available context | P2; assistant panel |
| S12 | Send question / disable busy | Input→user bubble→stream response; empty/busy guards, ReaderPanels:511,1048 | Textarea→user bubble and request, N/assistant/AssistantPanel:12,36 | PARTIAL | Legacy Enter submission, composer copy and layout differ | P1; assistant panel |
| S13 | Full document question context | Full paper chunks/fallback content plus history, backend AI route:176,218 | Only current page + selection, PaperContextBuilder:26 | WRONG | Build full-paper context while keeping selection/page anchors | P1; context builder/extraction |
| S14 | Response ownership | HTTP stream belongs to submitted paper/session, ReaderPanels:554 | Shared DSH adapter now matches submission echo/user message and accepts only its derived turn; live queue proof absent | ENV-GATED | Prove isolation with pre-existing events and unrelated queued turns | P0; client/dshTurn.ts; assistant runtime |
| S15 | Streaming indicator completes | isChatLoading=false in finally, ReaderPanels:661 | Owned DSH turn maps success/interruption/error to terminal UI state; live proof absent | ENV-GATED | Prove successful, cancelled and failed terminal cards in DSH | P1; AssistantPanel; client/dshTurn.ts |
| S16 | Fast/thinking selection | Two modes and outside-click dismiss, ReaderPanels:207,998 | No mode control | MISSING | Restore supported product mode over verified DSH capability; no fake toggle | P1; assistant domain/runtime/panel |
| S17 | Thinking details disclosure | Details with streaming/open then completed state, ReaderPanels:949 | Text-only runtime and no disclosure | MISSING | Map available public reasoning-summary events only | P1; assistant runtime/panel |
| S18 | Regenerate in thinking mode | Replaces last assistant reply, ReaderPanels:511,963 | Absent | MISSING | Restore regeneration contract with mode support | P1; assistant panel |
| S19 | Markdown formatting | MarkdownRenderer, ReaderPanels:959; components/MarkdownRenderer.tsx | MarkdownText returns plain p, AssistantPanel:41 | WRONG | Share existing Markdown rendering semantics | P1; shared renderer |
| S20 | Formula rendering | remark-math/rehype-katex in MarkdownRenderer | TeX text remains literal | MISSING | Port actual math rendering, not comment claiming host rendering | P1; shared renderer |
| S21 | Message scroll behavior | Autoscroll while near bottom; respects user scroll; image/resize correction, ReaderPanels:233–386 | No scroll observer/ref behavior | MISSING | Port scroll contract with unmount cleanup | P1; assistant panel |
| S22 | Chat error state | User-facing error bubble, ReaderPanels:656 | Error bubble, AssistantPanel:25 | PARTIAL | Recover busy and retain transcript; error vs response style needs parity | P2; assistant panel |
| S23 | Chat reload durability | ai_chat_sessions/messages persisted by backend route:398 | Local useState only; not reconstructed from DSH | MISSING | Durable per-paper session/transcript mapping | P1; native domain/repository |
| S24 | Assistant fullscreen/minimize | Panel callbacks in list/chat, ReaderPanels:782,895 | No corresponding panel controls | MISSING | Restore host layout callbacks | P1; FeaturePanelHost/reader |
| S25 | AI quota / model entitlement | 402/quota modal and configured tier, AI route:204 | DSH account owns runtime | INTENTIONALLY-REMOVED | Explicit account architecture decision | — |
| S26 | Translation initial status check | Get latest translation and render loading/ready, ReaderPanels:1150,1368 | No document status query, TranslationPanel:39 | MISSING | Native document task repository/status adapter | P0; translation service/domain |
| S27 | Start whole PDF translation | Legacy start→task lifecycle, ReaderPanels:1206 | Explicit unavailable text, no submit operation | MISSING | DSH-only translated text plus local non-AI PDF extraction/assembly | P0; translation controller/native assets |
| S28 | Translation queued/downloading/translating/uploading | Labels, percent/current/total, ReaderPanels:1270,1401 | Page text running only | MISSING | Preserve visible task states over the DSH/local pipeline | P0; TranslationPanel/domain |
| S29 | Cancel document translation | Disabled cancelling state, API cancel then cancelled, ReaderPanels:1236 | No document cancellation | MISSING | Cancel owned DSH turns/local assembly; never fabricate success | P0; translation controller |
| S30 | Retry failed translation | Clears error and starts task, ReaderPanels:1250,1468 | No document retry | MISSING | Restore failure card and retry | P0; translation panel |
| S31 | Display automatic retry count | Count surfaced while running/failed, ReaderPanels:1430,1456 | None | MISSING | Local task retry count to UI | P0; translation domain/panel |
| S32 | Translation survives panel switching | Server task independent of component; later checkStatus restores, ReaderPanels:1189 | No document task | MISSING | Durable status plus refresh on remount | P0; translation repository |
| S33 | Render translated PDF | PDFViewer source=translated, ReaderPanels:1480 | Plain source and translated text | WRONG | Preserve PDF layout and translated asset viewer | P0; TranslationPanel/native assets |
| S34 | Translated PDF zoom out/in | 0.5–3.0 at 0.1, ReaderPanels:1107,1307 | None | MISSING | Port controls to translated viewer | P0; TranslationPanel |
| S35 | Translated PDF page synchronization | Page callbacks update original Reader; syncedPage prop is declared but must verify actual reverse behavior, ReaderPanels:1284 | No translated PDF page mapping | MISSING | Reproduce actual one-way/two-way runtime behavior, not inferred comments | P0; Reader/translation |
| S36 | Download translated PDF | Blob download filename and open-URL fallback, ReaderPanels:1125 | None | MISSING | Download managed translated asset | P0; TranslationPanel |
| S37 | Annotate translated PDF | PDFViewer source=translated separates highlights; no quote control, ReaderPanels:1480; PDFViewer:795 | Highlight domain lacks source/type | MISSING | Preserve original/translated namespace and annotation type | P0; annotation domain/repository |
| S38 | Translation fullscreen/minimize | Buttons, ReaderPanels:1345,1356 | No corresponding controls | MISSING | Restore workspace controls | P0; FeaturePanelHost |
| S39 | Translation encouragement motion | TypewriterText timer rotation, ReaderPanels:47,1425 | None | MISSING | Port source motion and cleanup | P0; translation panel |
| S40 | Translation account quota | Backend monthly pages/count/concurrency checks | DSH/native accountless | INTENTIONALLY-REMOVED | Keep product error handling without SaaS tier UI | — |
| S41 | Vision construction panel | 72px toolbar, blurred demo, construction card/copy, ReaderPanels:1500 | Generic future-phase paragraph, FeaturePanelHost:18 | PARTIAL | Port real legacy placeholder presentation | P2; FeaturePanelHost |
| S42 | Vision fullscreen/minimize | Callback buttons, ReaderPanels:1515,1524 | Missing | MISSING | Restore workspace controls | P1; FeaturePanelHost |
| S43 | Vision subscription button | Visible but no event handler, ReaderPanels:1565 | Absent | LEGACY-ONLY | Record inert affordance; do not invent subscription delivery | P2 |

Count for the 43 old product rows after the R1 turn-ownership source refresh: PASS 0; PARTIAL 3; WRONG 4; MISSING 31; INTENTIONALLY-REMOVED 2; LEGACY-ONLY 1; ENV-GATED 2. ENV-GATED means source support exists but still lacks the paired DSH runtime ballot.

## Native enhancements and defects excluded from old feature count

- Selected-text translation and current-page text translation are Native additions, not proven old Web actions. They need honest runtime testing rather than padding parity counts.
- `N/translation/controller.ts:14` reads persistent cache before the try block; storage failure escapes normal error-state handling. `TranslationPanel:14` uses a detached `void` call.
- `TranslationPanel:32` labels an action “重新翻译” but calls the same cache-returning controller path (`controller.ts:16`). The action does not force regeneration: WRONG.
- Before the R1 shared adapter, both DSH runtimes could consume pre-existing events and accept an unrelated terminal event. `client/dshTurn.ts` now correlates the submission echo, derived turn and terminal reason; live queue/cancel/error evidence is still required. Partial cancelled translation must never be cached.
- Translation controller's hash comment says source text is rechecked for equality; repository `getPageTranslation` only looks up the hash key (`N/native/repository.ts:204`), so that claimed check does not exist.
- Async translation is not invalidated on page/paper change or unmount (`TranslationPanel:14`). Late results can update state after context change; result filtering hides some wrong-page display but does not establish lifecycle correctness.
- Native stop is an enhancement over this legacy assistant UI (no old stop handler found). Cancellation must act on the owned request, not an unrelated currently running host turn.

## Component contracts and structure

### StudyAssistantPanel → Native AssistantPanel

Inputs: legacy route paperId, userId and fullscreen/minimize callbacks; Native explicit PaperContext/runtime. Legacy state: parse status/progress, list/chat, sessions, active ID, selection/deletion confirmation, input, loading, fast/thinking menu, message thinking/content, manual scroll. Actions: build/retry index, create/open/back/select/delete/cancel, send, mode choose, regenerate, expand/collapse. Outputs: ETL and session API requests, streaming message state, layout callbacks. Persistence: paper-bound sessions/messages; parser status/chunks. Lifecycle: polls stop on unmount, viewport/mutation listeners and scroll timers clean up, outside-click listener closes mode menu. Keyboard: Enter sends in legacy input. Selection: chat-card selection is distinct from PDF selection. Visual states include initial spinner, unparsed card, running progress, failed card, empty/loading list, selection toolbar, normal user and AI cards, thinking details, streaming and error text. Native replaces this tree with context text→message list→optional selected-text action→textarea/form; this is a structural deviation, not a port.

### BilingualPanel → Native TranslationPanel

Inputs: route paperId/userId, page callbacks and layout callbacks; Native PaperContext. Legacy state: backend status, progress/current/total, error/retry, cancelling, translated URL, PDF page count and zoom. Actions/output: status→start mono PDF task→poll→translated PDF; retry/cancel/download/zoom/layout. Persistence: unique paper translation record, worker task ID, R2 PDF. Lifecycle: one-second poll while started; cleanup on unmount. Visual states: checking, introduction card, progress animation and quotations, retry count, cancelled guidance, failure/retry, completed PDF. Native tree is context header→selection/page buttons→text result→unavailable document-service notice; it does not preserve this product structure.

### VisionPanel → FeaturePanelHost placeholder

Inputs: fullscreen/minimize. State: none. Actions: expand/collapse; subscription button is inert. Outputs: layout callbacks only. Persistence/backend/router/keyboard/selection: none in component. Visual state: construction card and decorative blurred skeleton, meaningful existing fade-in. Native generic phase paragraph loses hierarchy, toolbar, icons and copy. Actual illustration/Mermaid generation has no component/service route in inspected tree; only figure metadata storage/retrieval exists.

## Backend route inventory and mutation mapping

All 28 Next route files are accounted for below. OPTIONS methods are CORS plumbing, not separate user capabilities. This is a source contract inventory, not deployed API verification.

| Route | Methods and old effects | Native mapping / source-visible disposition |
|---|---|---|
| `/api/upload/sign` | POST signs R2 upload and inserts paper; route:31,73 | `/paperviz/import` writes private asset then paper record; cloud signing intentionally replaced |
| `/api/upload/file` | POST validates multipart PDF, uploads R2 and inserts paper; route:25,173 | Native import validates extension/signature, 100 MiB HTTP limit; no project metadata input, P1 |
| `/api/papers` | GET owned/filterable paper list; POST metadata record; route:17,74 | repository listLibrary/importPdf only; no metadata-only create |
| `/api/papers/[id]` | GET paper/optional sections/figures; PATCH fields; DELETE soft trash or permanent R2+DB cleanup; route:22,89,150 | getReaderPaper returns only ID/title/asset; no PATCH/delete/trash/cascade, MISSING |
| `/api/papers/[id]/metadata` | GET sections/figures; POST replaces supplied sections/figures; route:25,107 | No metadata/figure tables or API, MISSING |
| `/api/papers/cleanup` | POST removes expired trash files and records; GET cleanup stats; route:19,171 | No trash or cleanup yet; preserve recoverability before permanent cleanup |
| `/api/projects` | GET owned projects; POST project row; route:7,33 | Reads project domain only; no creation, MISSING |
| `/api/projects/[id]` | PATCH title/subtitle/color; DELETE project; route:6,52 | No mutations; preserve schema project deletion SET NULL paper relation |
| `/api/notes` | GET by paper/user; POST content+format row; route:5,38 | `/paperviz/notes` GET/POST stores title/plain content/quote; format contract reduced |
| `/api/notes/[id]` | PATCH content+updated_at; DELETE; route:6,48 | `/paperviz/notes` PATCH/DELETE exists; source-only ENV-GATED persistence; rich format absent |
| `/api/highlights` | GET filters paper/user/source; POST position/content/annotation/color/source; route:5,45 | `/paperviz/highlights` GET/POST omits original/translated discriminator and annotation type |
| `/api/highlights/[id]` | DELETE owned annotation; route:5 | Native DELETE by ID exists; source-only ENV-GATED |
| `/api/ai-assistant` | POST validates query, checks parsing, loads full content/history, streams mode/thinking/content, saves user+assistant and updates preview; route:117,398 | DSH replaces provider; no paper session ownership/full content/persistence |
| `/api/ai-chat-sessions` | GET paper sessions; POST initial-query title; DELETE selected IDs; route:7,46,124 | No native chat tables/routes, MISSING |
| `/api/ai-chat-sessions/[id]/messages` | GET checks owned session then ordered messages; route:5 | No paper-bound reconstruction, MISSING |
| `/api/papers/[id]/translate` | POST checks file/quotas/current task and submits service; GET current status/result; route:40,330 | Document route intentionally not connected, MISSING product parity |
| `/api/papers/[id]/translate/cancel` | POST checks paper then specialist cancel; route:18 | No document cancel |
| `/api/papers/[id]/translate/callback` | POST completion callback updates/accounting; route:27 | No Native document callback/status adapter; account counters removed intentionally |
| `/api/ocr/callback` | POST callback updates paper ready/error and OCR-derived metadata; route:24 | No Native extraction task bridge |
| `/api/notifications` | GET inbox; PATCH all read; route:12,34 | SaaS user inbox, removed account integration; do not confuse with job status notification |
| `/api/notifications/[id]` | PATCH owned item read; route:10 | Same account inbox disposition |
| `/api/feedback` | GET own reports; POST bug/feature/experience/other with image uploads and record; route:29,49 | MISSING product feedback workflow; not automatically account-only |
| `/api/profile` | GET/PATCH profile; route:13,45 | INTENTIONALLY-REMOVED account |
| `/api/profile/avatar` | POST avatar R2 upload/profile update; route:34 | INTENTIONALLY-REMOVED account |
| `/api/user/tier` | GET entitlement | INTENTIONALLY-REMOVED account |
| `/api/user/usage` | GET usage/storage | INTENTIONALLY-REMOVED account |
| `/api/user/quota/config` | GET quota config | INTENTIONALLY-REMOVED account |
| `/api/user/quota/usage` | GET consumption/remaining | INTENTIONALLY-REMOVED account |

Backend supporting modules: `lib/auth.ts`, `ensureProfile.ts`, `supabase.ts` implement account ownership; `r2.ts` assets; `quota.ts` account rules; `redis-cache.ts` cache/rate limits; `llm.ts` fast/thinking provider calls; `prompt-manager.ts` loads system prompt; `tokenizer.ts` token estimation; `paper-db.ts:105,137,160,193,208` supports normalized 12-section retrieval, figures, page range and paper metadata. The active AI route loads full content rather than proving an interactive visualization API. `env.ts`, `proxy.ts`, instrumentation/config are infrastructure, not standalone product actions.

## Legacy remote service inventory — historical evidence only

Nothing in this table is an allowed Native dependency. It records the old
observable lifecycle to reproduce with DSH-only text generation and bundled
local non-AI PDF processing.

| Service/route | Actual source contract | Native coverage |
|---|---|---|
| python `/health` | Service health, main.py:69 | Infrastructure-only |
| python `/api/etl/trigger` | Internal-secret auth; lookup paper URL; idempotent parsing/parsed return; insert etl_tasks; Celery dispatch; paper parsing state, main.py:86 | MISSING native asset/task bridge |
| python `/api/etl/status/{task_id}` | Return status/progress/error, main.py:123 | MISSING |
| python `/parse_pdf` | Proxy legacy call to translation service, main.py:144 | LEGACY-ONLY compatibility endpoint |
| pdf `/health` | Health, main.py:109 | Infrastructure-only |
| pdf `/extract` | Internal auth/rate limit; completed/in-flight reuse; queued DB row then Celery task, main.py:147 | Current-page PDF.js text is partial substitute, not whole-paper extraction |
| pdf `/extract/status/{paper_id}` | Status/progress/page_count/text_length/task/times, main.py:210 | MISSING persistent extraction state |
| pdf `/extract/cancel/{paper_id}` | Reject terminal tasks, revoke terminate worker then mark cancelled, main.py:240 | MISSING |
| translation `/health` | Health, main.py:108 | Infrastructure-only |
| translation `/translate` | Internal auth, same-mode idempotency, reset progress/result, tier queue dispatch and save task ID, main.py:147 | No Native document request |
| translation `/translate/status/{paper_id}` | Status, mode, progress, PDF URL, error, retries and timing, main.py:216 | No Native document status |
| translation `/translate/cancel/{paper_id}` | Worker revoke and cancelled record, main.py:250 | No Native document cancellation |
| translation `/parse_pdf` | Legacy compatibility handler, main.py:282 | LEGACY-ONLY |

`python_service/etl/pipeline.py:168`, `pdf_service/tasks/extract.py:146` and `translation_service/tasks/translate.py:168` describe the old extraction/task/artifact lifecycle. Their Celery, cloud-storage, database, OCR/model and translation execution paths are historical evidence only. Native must not invoke or package them. The permitted replacement is bundled local non-AI PDF handling around DSH-generated text.

## Persistence and migrations

| Data | Old store/semantics | Native store/semantics | Result |
|---|---|---|---|
| Projects/papers | Foreign keys, projects deletion sets paper project NULL; owned records and metadata | paperviz_native projects/papers, records only, no mutation cascade | PARTIAL |
| Original PDF | R2 URL/file size, cloud upload/deletion | private asset staged→renamed→record, repository:95 | ENV-GATED restart verification required; record failure can leave orphan file |
| Reader position | Paper progress and frontend reader state (Reader audit owns exact behavior) | reader_positions page/zoom and append history, repository:145 | ENV-GATED; do not equate page number with percentage |
| Highlights | position JSON plus source=original/translated, content/annotation/color | normalized rects/page but no source/type, domain:73 | PARTIAL; translated annotations cannot be safely merged |
| Notes | content plus format tiptap_json/html/plain, schema:148 | Explicit plain-text note with quote fields, domain:88 | WRONG rich-text semantics until format-preserving editor/storage |
| Chats | ai_chat_sessions and cascade messages with owned paper identity | Only component array; host session not mapped | MISSING |
| Full PDF translations | paper_translations unique paper, task/status/progress/PDF URL | page hash-keyed plain-text translations only | MISSING document record/asset |
| Chunks/figures/metadata | sections/page anchors, figure context/assets and quality/task data | No domain tables | MISSING |
| History | Product Reader/Dashboard state | reading_history append-only events | Native enhancement/source-only ENV-GATED |
| Account/quotas | profiles/tier/config/monthly use/logs and RLS | Removed | INTENTIONALLY-REMOVED |
| Feedback | user_feedback including attachment image refs and status/reply | None | MISSING product workflow |

Migration coverage (all 25 migration files, including duplicate numeric prefixes):

| Migration | Semantics / Native disposition |
|---|---|
| 001_add_paper_translations | unique paper translation, paragraphs/text/status plus RLS; document domain missing |
| 002_add_markdown_v3 | bilingual/Chinese Markdown and figure URLs; legacy stored representations, no current Native document equivalent |
| 003_md_v3_dual_track | source/translated paragraphs, progress/model/extractor and figure assets; preserve only exercised current UI plus backward-compatible records |
| 004_add_immersive_pdf_url | translated PDF fallback URL; missing asset mapping |
| 005_alter_status_column_length | widen translation status; native task enum must cover actual current states |
| 006_refactor_translation_for_pdf2zh | mode, worker IDs, progress/retries/result/timing; missing native task schema |
| 007_update_status_check_constraint | includes current queued/downloading/translating/uploading/cancelled alongside legacy states |
| 008_add_highlights_source | original/translated discriminator and index; native missing |
| 009_update_schema_with_source | idempotent source guard and index; native missing |
| 010_add_notifications | system/update/welcome inbox, read flag, user RLS; account inbox |
| 011_add_ai_assistant | parse enum/status/progress, chunks, figures and etl_tasks/RLS; native missing extraction domain |
| 012_add_chat_sessions | per-paper/user sessions and ordered message ownership/cascade; native missing |
| 013_enhance_ai_assistant | chunk page_nums, figure context_text/r2_url, page index; native missing |
| 014_add_auto_cleanup_for_expired_papers | logs and 7-day soft-delete cleanup function; optional cron statements are commented, do not claim scheduler runs |
| 015_user_tiers_quota_system | tiers/config/monthly usage/logs, RLS, initialization/monthly reset/increment RPC; intentional account removal |
| 016_add_file_size_columns | original and translated byte sizes; native original size exists, translated asset absent |
| 016_update_translate_concurrent_tasks | account queue concurrency settings; intentional removal |
| 017_create_pdf_extract_tasks | unique paper extraction task, status/progress/count/error/times; native absent |
| 017_update_standard_plus_model | standard thinking-model entitlement; account removal, not permission to remove product mode selector silently |
| 018_create_user_feedback | feedback categories, attachments and status, ownership/RLS; product workflow missing |
| 019_add_query_indexes | paper/date/status, note/highlight ownership and session date indexes; storage architecture may replace indexes |
| 019_fix_token_quota | account tier quota adjustments; intentional removal |
| 020_add_user_guide_paper | registration trigger seeds guide project/paper; account trigger removed, product guide discovery requires independent decision |
| 020_adjust_standard_quota | standard document-count quota reduction; intentional removal |
| 021_add_user_guide_to_existing_users | inserts guide into existing welcome projects; no automatic Native legacy-data migration |

The migration table enumerates **25 files**; numeric prefixes are not a file count. `supabase/schema.sql` additionally defines eight base tables (profiles/projects/papers/chats/highlights/paper_metadata/paper_figures/notes), RLS policies, updated_at triggers and new-user seeding. `setup_phase2_demo.sql` is legacy demo setup, not proof of production data or Native migration. No migration was executed during this audit. Native domain version 3 accepts version 2 and uses per-record schema defaults (`N/native/domain.ts:111`); this is not a Supabase import migration. Defaults do not recover missing rich content/source discriminators.

## Bounded remediation targets

1. **P0 response isolation:** preserve request→owned stream→terminal outcome; fix event baseline/turn correlation and cancellation semantics in both runtimes. Add regression covering preexisting events, unrelated queued turn completion, errors and cancellation. No broad UI redesign.
2. **P1 Assistant area:** target legacy index/list/chat contract, full-paper context, durable paper session ownership, Markdown/math and terminal/scroll states. Port display renderer; introduce minimal explicit chat/extraction domain. Verify model-mode capabilities before rendering actionable controls.
3. **P0 Translation area (S26–S39):** target start→progress→cancel/retry→preserved-layout PDF→download/reopen, including visible progress/retry/motion states. Generate every translated string through DSH, then use bundled local non-AI PDF extraction/layout/assembly with managed assets and local task/status persistence. A page-only DSH answer is not an acceptable replacement. Never report a task as running if no real DSH/local submit exists.
4. **P1 native repositories:** project mutations, paper edit/move/trash/restore/permanent deletion must preserve legacy referential semantics. Implement restoration before deletion; preserve rich note format and annotation source/type. Root area audit owns full UI action count.
5. **P2 Vision:** port actual construction panel and source copy. Do not build new visualization functionality under parity scope. Feedback is product workflow even though legacy transport needs account ownership; its disposition remains a product decision, not an assumed account removal.

No runtime/style scores are assigned by this source-only artifact. Matching component dimensions and concrete source copy is prerequisite evidence, not a substitute for same-state screenshots/computed-style comparison or a real DSH restart.
