# R0 source audit — Shell, Landing, Auth, Library, Settings

Baseline: 2026-09-08, source audit before recovery. This artifact is a sub-inventory for the full audit, not a runtime parity certificate. The audit did not intentionally change product source; the old-Web checkout already contains the tracked diff recorded in the root audit, which remains semantically unresolved. No AGENTS.md was found by repository/parent inventory. Read the user specification, rebuild matrix, UI fidelity audit, design rules and relevant historical worklog sections; their historical PASS labels are not carried forward.

## Evidence and counting

Each row below is one capability/observable state. `D` means `pages/Dashboard.tsx`; `L` means `pages/Landing.tsx`; `V` means `packages/dsh-client-ui-paperviz/src/library/LibraryView.tsx`; `P` means `packages/dsh-client-ui-paperviz/src/client/PaperVizPanel.tsx`; `R` means `packages/dsh-client-ui-paperviz/src/native/repository.ts`; `A` means `lib/api.ts`; `F` means `components/FeedbackSettings.tsx`. Native target abbreviations resolve inside `packages/dsh-client-ui-paperviz/src/`. Line numbers refer to the audited baseline. Absence conclusions use the complete Native LibraryView, controller, domain, data adapter and native HTTP/repository surface, not a keyword search alone.

No current side-by-side runtime evidence was collected by this sub-audit. Existing source-equivalent paths are ENV-GATED. Source-demonstrated defects remain MISSING/PARTIAL/WRONG regardless of runtime availability. Native-only enhancements are discussed separately, excluded from old capability count. Landing discovery has not been explicitly removed by the user; authentication and account features have.

## Action-level matrix

| ID | Area | Feature | Old Web Contract | Native Current | Status | Evidence | Gap | Target | Files |
|---|---|---|---|---|---|---|---|---|---|
| L01 | Landing | Product orientation entry | Home route presents hero, features, about | Starts Library only | MISSING | App.tsx:31; L:286; P:129 | No discoverable product introduction | P2 adapt Landing content | client/PaperVizPanel.tsx |
| L02 | Landing | Scroll to features | Header/hero button smooth-scrolls features | No introduction | MISSING | L:111,293,325 | Entry absent | P2 source-based orientation | client/PaperVizPanel.tsx |
| L03 | Landing | About navigation | Header scrolls about section | Absent | MISSING | L:295 | Entry absent | P2 adapt about | client/PaperVizPanel.tsx |
| L04 | Landing | Carousel autoplay | Four feature slides rotate every 4 seconds | Absent | MISSING | L:38,79 | No feature preview | P2 port carousel | library/LibraryView.tsx |
| L05 | Landing | Carousel hover pause | Hover pauses, leave resumes | Absent | MISSING | L:408 | No preview state | P2 preserve lifecycle | library/LibraryView.tsx |
| L06 | Landing | Carousel drag | Swipe threshold changes slide/direction | Absent | MISSING | L:426 | Gesture absent | P2 port if orientation ported | library/LibraryView.tsx |
| L07 | Landing | Carousel indicators | Click indicator changes active slide | Absent | MISSING | L:466 | Indicator absent | P2 port | library/LibraryView.tsx |
| L08 | Landing | Legal document viewing | Fetch Markdown, loading/error, close modal | Absent | MISSING | L:24,587,600 | Product legal/about access absent | P2 adapt bundled notices | client/PaperVizPanel.tsx |
| L09 | Account | Pricing navigation/cards | Subscription section/cards | No quota or billing | INTENTIONALLY-REMOVED | L:294; components/subscription/PricingCard.tsx | Explicit account removal | None | — |
| L10 | Account | Login | Email/password submit → Dashboard, loading/error | No login | INTENTIONALLY-REMOVED | pages/Login.tsx:29,39,110 | Explicit removal | None | — |
| L11 | Account | Password visibility | Toggle masked password | No login | INTENTIONALLY-REMOVED | pages/Login.tsx:138 | Explicit removal | None | — |
| L12 | Account | Register | Name, educational email, password validation, agreement | No register | INTENTIONALLY-REMOVED | pages/Register.tsx:61,92 | Explicit removal | None | — |
| L13 | Account | Verification resend | Resend verification email with outcome | No register | INTENTIONALLY-REMOVED | pages/Register.tsx:135 | Explicit removal | None | — |
| L14 | Account | Password reset email | Validate email, send recovery link | No recovery | INTENTIONALLY-REMOVED | pages/ResetPassword.tsx:41 | Explicit removal | None | — |
| L15 | Account | Recovery callback | Hash-route conversion and session validation | No callback | INTENTIONALLY-REMOVED | index.tsx:10; pages/auth/UpdatePassword.tsx:35 | Explicit removal | None | — |
| L16 | Account | New password commit | Match/minimum validation, update, sign out, login redirect | No account | INTENTIONALLY-REMOVED | pages/auth/UpdatePassword.tsx:47 | Explicit removal | None | — |
| L17 | Shell | Library to paper | Card click routes paper ID/title to Reader | Store selects ID and renders Reader | ENV-GATED | D:1370,1591; V:13; P:129 | Current real host click unverified | Verify actual paper | client/store.ts |
| L18 | Shell | Return Library | Reader back returns Dashboard | Reader onBack selects Library | ENV-GATED | App.tsx:36; P:129 | Current runtime unverified | Verify back/reopen | client/PaperVizPanel.tsx |
| L19 | Shell | Brand/home within Library | Logo exits project and clears selection/dialog state | Static P brand | MISSING | D:927,1152; P:118 | Logo no navigation action | P1 port reset semantics | client/PaperVizPanel.tsx |
| L20 | Library | Load paper/project records | Cached authenticated lists, stale refresh | Same-origin uncached local snapshot | ENV-GATED | D:118,287; R:85; client/libraryDataSource.ts:16 | Actual runtime reload unverified | Verify local replacement | client/libraryDataSource.ts |
| L21 | Library | Loading skeletons | Keep composition, six paper skeletons when empty | Whole-view loading seal/text | PARTIAL | D:360,1363; V:41 | Geometry and loading copy differ | P2 port skeleton placement | library/LibraryView.tsx |
| L22 | Library | Failed list load | Console error then loading ends | Visible error and retry | PARTIAL | D:177; V:42 | Intentional improvement needs documented state delta | Retain useful error, align composition | library/LibraryView.tsx |
| L23 | Library | Empty create-paper tile | Permanent new-paper tile even empty | Empty illustration and import CTA | PARTIAL | D:1352,1572; V:60 | Old creation affordance/copy absent | P1 restore tile and form | library/LibraryView.tsx |
| L24 | Search | Title suggestion list | Typing title shows matching popup without filtering shelf | Inline title/author filter modifies shelf | WRONG | D:379,1191; V:33 | Different operation and matching scope | P1 port suggestion behavior | library/LibraryView.tsx |
| L25 | Search | Suggestion open | Click result opens paper, clears query/focus | Filtered card open only | MISSING | D:385,1198; V:60 | No suggestion interaction | P1 port open/result | library/LibraryView.tsx |
| L26 | Search | Consult focus | 查阅 focuses input without submit | Absent | MISSING | D:407,1177; V:53 | Button absent | P1 port control | library/LibraryView.tsx |
| L27 | Search | Outside dismiss | Document mousedown dismisses suggestions, cleanup | No popup | MISSING | D:393 | Lifecycle absent | P2 port dismiss | library/LibraryView.tsx |
| L28 | Projects | Create project | New-project card opens form then persistent create | No create button/API | MISSING | D:517,541,1439; V:59 | Cannot create native project | P1 UI/controller/repository | library/*; native/http.ts; native/repository.ts |
| L29 | Projects | Edit title | Hover edit opens prefilled form, updates API | Display only | MISSING | D:525,571,1488 | Rename absent | P1 port edit | library/*; native/* |
| L30 | Projects | Edit subtitle | Form updates description | Display only | MISSING | D:571,2182 | Edit absent | P1 port edit | library/*; native/* |
| L31 | Projects | Cover color | Select palette previews and persists cover color | Displays seeded color | MISSING | D:15,2196; V:22 | Palette/action absent | P1 port palette | library/*; native/* |
| L32 | Projects | Live cover preview | Form updates binder preview | No form | MISSING | D:2113 | Preview absent | P2 port preview | library/LibraryView.tsx |
| L33 | Projects | Cancel/edit close | Cancel/backdrop/close discards edits | No form | MISSING | D:2104,2157,2216 | Dialog absent | P1 port dialog | library/LibraryView.tsx |
| L34 | Projects | Delete confirmation | Second delete click deletes project, unassigns papers | No project deletion | MISSING | D:604 | Organizing workflow absent | P1 transactional unassign/delete | library/*; native/* |
| L35 | Projects | Enter project | Dedicated cover/banner, breadcrumb, project papers/actions | All projects remain plus filtered paper grid | PARTIAL | D:1251,1265; V:59 | Missing project presentation/workspace | P1 port project view | library/LibraryView.tsx |
| L36 | Projects | Exit project | Clears active folder and batch/dialog state | 查看全部 clears filter | PARTIAL | D:927; V:59 | Breadcrumb/reset semantics simplified | P1 restore exit contract | library/LibraryView.tsx |
| L37 | Projects | Counts | Count papers belonging to project | Snapshot counts per ID | ENV-GATED | D:336; V:59 | Mutation/reload verification absent | Verify after real mutations | library/LibraryView.tsx |
| L38 | Projects | Project ordering | Create prepends project | Repository alphabetical title sort | WRONG | D:567; R:88 | New item not guaranteed first | P2 match legacy order after backend audit | native/repository.ts |
| L39 | Cards | Title/authors/year/type | Centered paper title, authors, footer metadata | Fields present | ENV-GATED | D:1399,1408; V:13 | Actual typography/long titles unverified | Runtime same data comparison | library/LibraryView.tsx |
| L40 | Cards | Hover edit | Hover icon stops card-open propagation | Only whole-card button | MISSING | D:1387,1608; V:13 | No metadata entry | P1 port card action | library/LibraryView.tsx |
| L41 | Cards | Selection mode | Manage toggles selection UI, selected ring, count | No selection | MISSING | D:265,1331,1560 | Cannot organize multiple papers | P1 port selection | library/* |
| L42 | Cards | Toggle selection | Card toggles Set instead of opening Reader | Always opens | MISSING | D:906,1370; V:13 | Missing mode semantics | P1 port | library/* |
| L43 | Cards | Exit selection | Cancels selection/delete confirmation | Absent | MISSING | D:1313,1547 | Missing cleanup | P1 port | library/* |
| L44 | Upload | Select PDF | File field with file title fallback | Hidden file input imports immediately | PARTIAL | D:649,1830; P:102 | No review/edit before import | P1 port import form | library/*; client/PaperVizPanel.tsx |
| L45 | Upload | Edit title before import | Required form title, filename fallback | Filename-derived title | MISSING | D:1876; client/libraryDataSource.ts:23 | User cannot title import | P1 port input | library/*; client/libraryDataSource.ts |
| L46 | Upload | Authors before import | Optional authors/subtitle saved by update API | Always empty authors | MISSING | D:1890; A:334; R:106 | Metadata lost at import | P1 persist authors | library/*; native/* |
| L47 | Upload | Project target | Defaults current folder, selectable unassigned/project | No project input, no assignment | MISSING | D:639,1905; R:103 | Import into project unavailable | P1 persist target | library/*; native/* |
| L48 | Upload | Progress states | Preparation/upload/process/parse stage text | No busy state until post-import refresh | MISSING | D:670; A:298,329,337; P:106 | Silent operation/duplicate trigger | P1 visible busy states | client/PaperVizPanel.tsx |
| L49 | Upload | Busy controls | File picker disabled during progress, submit busy | Upload stays triggerable | MISSING | D:1830,1935; V:54 | Repeated submission possible | P1 disable during active operation | library/*; client/PaperVizPanel.tsx |
| L50 | Upload | Error and retry | Alert error; preserve form/file for retry | Alert after immediate import | PARTIAL | D:683; P:107 | No preserved editable attempt UI | P1 preserve failed draft | library/* |
| L51 | Upload | Post-success reload | Close modal, invalidate cache, reload papers | Reload local snapshot | ENV-GATED | D:677; P:106 | Actual import click/reload unverified | Runtime verify | client/PaperVizPanel.tsx |
| L52 | Upload | Parse initiation | Upload → processing → legacy parse request | Saves local PDF as ready | PARTIAL | A:329,338; R:95,223 | Native may replace this only with bundled local non-AI extraction; generated text must use DSH | P1 service audit owns contract | native/* |
| L53 | Upload | No-file placeholder | Form can create transient local paper without PDF | Requires PDF | MISSING | D:690 | Legacy visible action absent; not durable legacy behavior | P2 explicitly decide placeholder semantics | library/* |
| L54 | Paper edit | Rename paper | Prefilled title then updatePaper | No edit UI/API | MISSING | D:708,720 | Cannot rename | P1 port mutation | library/*; native/* |
| L55 | Paper edit | Edit authors | Prefilled authors saved | No edit UI/API | MISSING | D:734,2028 | Cannot edit authors | P1 port mutation | library/*; native/* |
| L56 | Paper edit | Change/unassign project | Folder select, UUID or null API | No edit UI/API | MISSING | D:723,2042 | Cannot organize single paper | P1 port assignment | library/*; native/* |
| L57 | Paper edit | Preview/cancel | Live card preview plus cancel/backdrop | No edit modal | MISSING | D:1962,1971,2064 | No reversible draft | P2 port preview/dialog | library/LibraryView.tsx |
| L58 | Trash | Soft-delete paper | Two clicks, API soft-delete, move into trash | No delete | MISSING | D:748; A:201 | Missing destructive workflow/recovery | P1 tombstones | library/*; native/* |
| L59 | Trash | Batch-delete selection | Two-click confirmation, LOCAL state only | Absent | MISSING | D:779 | Missing UI; legacy persistence bug recorded | P1 explicit durable native adaptation | library/*; native/* |
| L60 | Trash | View deleted cards | Separate trash section with delete date | No trash snapshot/UI | MISSING | D:139,1641 | Deleted inventory absent | P1 port trash | library/*; native/* |
| L61 | Trash | Restore | API restore, preserve folder only if exists | Absent | MISSING | D:805 | Recovery absent | P1 port restore | library/*; native/* |
| L62 | Trash | Permanent delete | Per-trash-card permanent API delete | Absent | MISSING | D:822,1682 | Action absent | P1 port deletion | library/*; native/* |
| L63 | Trash | Empty all | Second click within 4s, parallel permanent deletes | Absent | MISSING | D:833,1650 | Action/timeout absent | P1 port confirmation | library/*; native/* |
| L64 | Organization | Batch move | Choose target project, Promise.all update paper assignments | Absent | MISSING | D:856,2424 | Cannot move selection | P1 port batch move | library/*; native/* |
| L65 | Organization | Create project from move | Move dialog create action switches to project form | Absent | MISSING | D:2402 | Linked workflow absent | P1 port transition | library/* |
| L66 | Organization | Add existing papers | Project add dialog lists unassigned papers only | Absent | MISSING | D:351,1323,1748 | Candidate rule/UI absent | P1 port add picker | library/* |
| L67 | Organization | Commit add selection | Assign selected papers to active project | Absent | MISSING | D:880,1796 | Mutation absent | P1 port operation | library/*; native/* |
| L68 | Organization | No add candidates | 没有可归档的论文 / all archived empty state | Absent | MISSING | D:1782 | State absent | P2 port exact copy | library/LibraryView.tsx |
| L69 | Profile | Display name save | Temporary profile, API update, cancel draft | Removed | INTENTIONALLY-REMOVED | D:417,426,980 | Explicit profile removal | None | — |
| L70 | Profile | Avatar upload | Preview, upload busy, rollback/error | Removed | INTENTIONALLY-REMOVED | D:485,948 | Explicit profile removal | None | — |
| L71 | Profile | Change password | Current/new/confirm, visibility, error/success | Removed | INTENTIONALLY-REMOVED | D:428,1014 | Explicit account removal | None | — |
| L72 | Profile | Billing/quota | Billing tab, usage/subscription components | Removed | INTENTIONALLY-REMOVED | D:1106; contexts/QuotaModalContext.tsx | Explicit quota removal | None | — |
| L73 | Profile | Account deep links | ?tab=account/billing/subscription opens settings | Removed | INTENTIONALLY-REMOVED | D:191 | Explicit account removal | None | — |
| L74 | Settings | Feature update preference | Uncontrolled default-checked checkbox, no save handler | Absent | MISSING | D:993 | Product preference appearance absent; legacy persistence NOT implemented | P2 document/adapt product preference | client/PaperVizPanel.tsx |
| L75 | Settings | Weekly report preference | Uncontrolled checkbox, Coming Soon label | Absent | LEGACY-ONLY | D:1000 | Advertised unfinished legacy service, not working workflow | Preserve inventory; no fake implementation | — |
| L76 | Notification | Open center/unread badge | Header opens list, accent unread state | No notification entry | MISSING | D:1223,2248 | Product update/system notices not covered by account removal | P2 classify product notices and adapt | client/PaperVizPanel.tsx |
| L77 | Notification | List/empty/timestamps | Relative time, types, unread tint, empty copy | Absent | MISSING | D:2296,2311,2356 | States absent | P2 port relevant notices | client/PaperVizPanel.tsx |
| L78 | Notification | Detail/read marking | Click opens full text, API marks read, back to list | Absent | MISSING | D:2255,2325; A:573 | Read-state operation absent | P2 local notice domain if retained | native/*; client/* |
| L79 | Notification | Mark all read | Button if unread; API then all read | Absent | MISSING | D:2269; A:583 | Action absent | P2 adapt | native/*; client/* |
| L80 | Feedback | Select issue category | Bug/feature/experience/other options | No feedback surface | MISSING | F:5,198 | Product feedback not inherently account-only | P2 explicit transport/product decision | client/PaperVizPanel.tsx |
| L81 | Feedback | Title/description validation | Trim, required, visible error | Absent | MISSING | F:94,225,238 | Form absent | P2 port | client/PaperVizPanel.tsx |
| L82 | Feedback | Attach images | Max five images, image MIME, 5MB each, previews | Absent | MISSING | F:12,50 | Attachment workflow absent | P2 adapt transport | client/* |
| L83 | Feedback | Remove attachment | Remove selected file/preview | Absent | MISSING | F:85,265 | Action absent | P2 port | client/* |
| L84 | Feedback | Submit/cooldown | API submit, busy, success reset, 60s throttle | Absent | MISSING | F:94; A:789 | No equivalent service/result | P2 adapter decision required | native/*; client/* |
| L85 | Feedback | History/status/reply | Fetch history, status badge, admin reply, loading/empty | Absent | MISSING | F:33,150,342 | Review workflow absent | P2 adapter decision required | native/*; client/* |
| L86 | Feedback | Open attachment | Linked image opens new tab | Absent | MISSING | F:379 | Action absent | P2 retain asset link | client/* |

## Important component contracts

### Dashboard / project workspace

Location D:49–2539. Inputs are authenticated session, `?tab`, paper/project/profile/notification APIs. State includes active folder, modal mode/forms, notification detail, profile drafts, selection Sets, independent confirmation flags, upload progress, loading, search focus. Outputs are routes and API mutations. Main structure is fixed 80px header (D:1150), scrolling main, conditional project banner and paper grid OR archive binder grid plus My Library paper grid, followed by trash. Modal siblings host add/import/edit/project/notification/move/profile. Project exit clears selections and dialogs. Card edit stops propagation. No generic Escape handler found in Dashboard. Enter is form submit only where forms are rendered; do not invent global shortcuts.

Persistence: cachedFetch five-minute stale-while-revalidate papers/projects; caches invalidated selectively. Single delete/restore/permanent delete/project mutations call APIs. Batch-delete only mutates React arrays (D:779), and no-file paper creation only creates a transient `paper-${Date.now()}` (D:690). These are legacy implementation defects, not proven durable contracts. Batch move/add use Promise.all; partial failure can leave backend partly changed while UI catches error. Any native improvement must be explicitly recorded rather than reproducing data loss.

Visual states: card hover lift/shadow; manage mode selected scale/ring/checkbox; edit action visible on hover; paper skeletons when loading and no records; create tiles remain in both all/project grids; deletion confirmation copy changes; upload stage disables controls; add dialog disabled submission when selection empty; alert/console errors as stated in matrix. No global sort selector, drag-drop upload, paper status filter, or recently-read Dashboard section was found. `progress` and `_status` are mapped but not evidence that visible progress/status controls work. Do not create inventory items from the Landing marketing promise of a bookmark progress rope.

### Search

Location D:379–416,1158–1220. Input is title query over all active papers. State query/focus. Results overlay header, not archive filtering. Clicking result routes to Reader with title and clears query/focus. 查阅 focuses input. Document mousedown dismisses; effect removes listener on unmount. Native's inline title-and-author filtering is a product-semantic difference, not an equivalent implementation.

### Import / paper editor / project editor

Location D:517–777,1812–2240. Forms hold drafts separate from records. Create defaults project to active folder; file selection fills title only if blank. Two-pane modal includes preview and form. Save calls upload/update/create and closes on success; uploaded file workflow sets progress, triggers parsing without blocking on parse-service failure. Editing preloads fields. Cancel/backdrop close discard current form at next open. Delete is explicit two-click confirmation. Project color palette drives live material preview and persistence. Native current direct input→POST cannot represent these intermediate states.

### Feedback and settings

F accepts no props and loads history on mount. State includes category/title/description/files/previews/busy/success/error/history/loading/lastSubmitTime. Backend boundary is authenticated submitFeedback/getUserFeedback; bug and feature feedback are product capabilities, so lack of an account does not by itself authorize removal. Current uncontrolled notification checkboxes do not persist. No actual reader-language/display preference was located in Dashboard settings. Billing/account profile behavior is explicitly removed; placeholder weekly email is LEGACY-ONLY. Product notifications include update/system content, so do not blanket-remove the whole center as SaaS.

### Native library and shell

V receives load state and refresh/open/upload callbacks. It owns query/project ID only; controller owns loading/error/ready and data source only defines loadLibrary. P owns local hidden file picker; direct import errors use window.alert. Native repository reads projects/papers, validates PDF signature, atomically renames staged asset then puts paper record; local PDF import itself does not populate authors/project or trigger processing. A reserved projects table is not implemented project management.

P's overlay close/backdrop/Escape resets view to Library. Sidebar toggle only changes open boolean in client/store.ts, so close paths differ. Native outer header + inner library toolbar is a NEW structural split. Resizable overlay is an allowed native enhancement; keyboard-accessible buttons/focus styles improve legacy accessibility. Those enhancements do not satisfy absent old actions.

## UI hierarchy/source mapping

| Native component | Old source/structure | Current structural difference | Status |
|---|---|---|---|
| PaperVizPanel brand/header | D:1150 header includes Logo/search/profile/notices | Static P instead of Logo; search moves into body; 65px vs actual Dashboard 80px | PARTIAL |
| Library toolbar | D:1158 header search + D:1511 paper section controls | New eyebrow/我的书架 heading, upload/refresh, missing manage | WRONG |
| ProjectCard | D:1473 binder: spine/label/metadata/edit | Simplified glyph and label; no edit/color form | PARTIAL |
| PaperCard | D:1367 and D:1587 card body/hover action/selection overlay | Semantic button improves focus but omits action hierarchy | PARTIAL |
| Project-selected Library | D:1251 dedicated project banner/breadcrumb/actions | All-project cards persist over filtered shelf | WRONG |
| Empty Library | D:1352/1572 create tile | Dedicated empty card with different copy/action | PARTIAL |
| Native state view | D:360 skeleton cards within normal grid | Replaces whole Library | PARTIAL |

Computed styles are not claimed from source alone. Source constraints: D:1150 actual Dashboard header is h-20 (80px), contradicting historical broad 65px header claim; project spine legacy 12px vs Native CSS 10px; Native project/card grids use 20px gaps and min tracks 220/170px vs legacy responsive 1→6 columns and 32/40px gaps; Native title 19px vs legacy 20px; paper hover -4px vs legacy -5px; native folder icon ⌂, refresh ↻, brand P differ from Material Symbols/Logo. See library/LibraryView.module.css:30–49 and D:1374,1348,1570. These are concrete comparison candidates; real equal-size screenshots/computed-style extraction still required. No numerical fidelity score asserted.

## Priorities and bounded remediation plan

P0: no source proof that basic local PDF import/open is broken, but real import/read/restart remains a runtime gate. Do not call it PASS from old logs.

P1 Library: first recover project/paper mutations and reversible trash state in repository/API; then port import/edit/project dialogs, selection/move/add, project workspace and old search semantics as one Library area. Write the target contract before product edits. Keep transport/domain separation; do not duplicate the whole legacy Dashboard or edit ground truth.

P2: source-exact skeletons/empty/error/copy/card icons and geometry; source-based Landing orientation/about/legal access; decide product notification/feedback transport without treating user-facing actions as account-only. Any deferred capability needs explicit matrix status, not historical phase exclusion.

R0 completeness boundary: this sub-audit covers assigned shell/landing/auth/Dashboard/library/project/card/upload/profile/settings/notifications/feedback source actions and key state contracts. Reader recent-paper/history/metadata is owned by the Reader audit. No Dashboard sort/recent UI exists to migrate; do not count hypothetical controls. Historical backend contracts and current runtimes require the other audit evidence. Thus this file alone cannot establish full-project inventory completion.

## Counts at audited baseline

Old capability rows: 86. PASS: 0, PARTIAL: 8, WRONG: 2, MISSING: 56, INTENTIONALLY-REMOVED: 13, ENV-GATED: 6, LEGACY-ONLY: 1. Counts apply only to the action-level matrix, excluding repeated contract/structure descriptions.
