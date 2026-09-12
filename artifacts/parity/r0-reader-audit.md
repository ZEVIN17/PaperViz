# R0 Reader, PDF, Selection and Notes source audit

Initial product-audit snapshot captured 2026-09-08; current ledger checkpoint refreshed 2026-09-12 after the first R1 source changes. No legacy source was intentionally modified by this audit. The old-Web checkout does contain a pre-existing tracked diff described in the root audit; it is not evidence produced here and still requires semantic restoration. No applicable AGENTS.md was discovered beneath the workspace parent (excluding dependency/venv directories). User attachment and four history/design documents were consulted; historical PASS claims are not carried forward. This report contains source evidence, not paired-runtime PASS evidence. Runtime operation, screenshot matching, computed styles and restart proof must be supplied by the coordinating runtime audit. Source-equivalent rows remain ENV-GATED.

## Evidence shorthand

- O = `pages/Reader.tsx`
- P = `components/reader/PDFViewer.tsx`
- S = `components/reader/ResizableSplitter.tsx`
- N = `components/reader/InspirationNotesPanel.tsx`
- T = `components/reader/NoteEditorToolbar.tsx`
- Q = `components/reader/extensions/PdfQuoteBlock.tsx`
- RV = `packages/dsh-client-ui-paperviz/src/reader/ReaderView.tsx`
- PV = `packages/dsh-client-ui-paperviz/src/reader/PDFViewer.tsx`
- NS = `packages/dsh-client-ui-paperviz/src/reader/NotesPanel.tsx`
- FS = `packages/dsh-client-ui-paperviz/src/reader/FeaturePanelHost.tsx`
- RS = `packages/dsh-client-ui-paperviz/src/reader/ResizableSplitter.tsx`
- CSS = `packages/dsh-client-ui-paperviz/src/reader/ReaderView.module.css`
- ADS = `packages/dsh-client-ui-paperviz/src/client/nativeAnnotationDataSource.ts`

Every Native target below is in that same Native reader directory unless ADS is named. Line references describe the R0 source snapshot and may move after remediation.

## Action-level feature matrix

| ID | Area / action | Old Web contract | Native current | Status | Evidence | Gap / target / files | Priority |
|---|---|---|---|---|---|---|---|
| R01 | Open paper | Fetch paper, resolve URL/title, show Reader | Controller fetches local paper and position | ENV-GATED | O:125–155; RV:12–25 | Exercise genuine PDF open; RV/controller | P0 |
| R02 | Return to library | 工作台 breadcrumb navigates dashboard | 返回书架 invokes onBack | PARTIAL | O:553–559; RV:53 | Restore breadcrumb placement/copy within native shell; RV | P2 |
| R03 | Initial paper loading | ReaderSkeleton overlay | Plain 正在打开论文… | PARTIAL | O:590–595; RV:39 | Port loading skeleton; RV | P2 |
| R04 | Load PDF | react-pdf document/text/annotation layers | Same libraries with bundled worker | ENV-GATED | P:662–700; PV:40–45 | Real text-layer and link-layer validation; PV | P0 |
| R05 | Continuous page scrolling | All pages in vertical document, 16px gaps | All pages now render in one vertical document | ENV-GATED | P:675–719; PV:57–82 | Prove long-scroll rendering and memory behavior in DSH; PV/RV | P0 |
| R06 | Scroll updates current page | IntersectionObserver threshold .5 | A .5-threshold observer now updates current page | ENV-GATED | P:170–198; PV:57–82 | Prove page ownership and absence of scroll/write loops; PV/RV | P0 |
| R07 | Current-page indicator | Floating top-left indicator fades after 2s | Permanent header fraction | WRONG | P:61–75,841–846; RV:53 | Restore transient indicator; PV/CSS | P2 |
| R08 | Zoom out | .2 decrement with .5 lower bound | .6 lower bound | WRONG | P:152–155,624–633; RV:53 | Match bound and increment; RV/PV | P1 |
| R09 | Zoom in | .2 increment with 3.0 upper bound | 2.4 upper bound | WRONG | P:152–155,635–640; RV:53 | Match 3.0 cap; RV/PV | P1 |
| R10 | Zoom toolbar position | 72px header inside original PDF pane | Controls in whole-reader header | WRONG | P:620–645; RV:53; CSS:2 | Restore pane toolbar hierarchy; RV/PV/CSS | P1 |
| R11 | PDF loading state | Centered animated spinner | Text loading line | PARTIAL | P:667–672; PV:41 | Port spinner/copy/dimensions; PV/CSS | P2 |
| R12 | PDF load error | Icon and message inside viewport | Document error plus parent message | PARTIAL | P:654–660; PV:41; RV:54 | One equivalent viewport error state; PV/RV | P2 |
| R13 | Default workspace | Bilingual selected | Translation selected | ENV-GATED | O:38; RV:21 | Runtime check default active dock; RV/FS | P1 |
| R14 | Switch translation dock | Show panel; reset minimized/fullscreen | Show panel only | PARTIAL | O:631–639; FS:22 | Restore layout transitions; FS/RS | P1 |
| R15 | Switch notes dock | Show panel; reset minimized/fullscreen | Show panel only | PARTIAL | O:644–652; FS:22 | Restore layout transitions; FS/RS | P1 |
| R16 | Switch assistant dock | Show panel; reset minimized/fullscreen | Show panel only | PARTIAL | O:657–665; FS:22 | Restore layout transitions; FS/RS | P1 |
| R17 | Switch vision dock | Show VisionPanel | Placeholder future-phase copy | MISSING | O:534,670–678; FS:16 | Port real Vision contract; FS (detailed AI audit) | P1 |
| R18 | Minimize workspace | Hide middle, original occupies 95% | No action/state | MISSING | O:496–509; S:112–145; RS | Add minimize with restore; RS/FS | P1 |
| R19 | Fullscreen workspace | Hide original, middle fills remaining area | No action/state | MISSING | O:496–509; S:112–145; RS | Add fullscreen and return; RS/FS | P1 |
| R20 | Drag splitter | Default50%, clamp30–70%;12px overlay handle | Default54%, clamp30–70%;8px flow handle | PARTIAL | O:607–610; S:123–135; RS:9–25; CSS:10 | Restore proportions/handle, retain pointer cleanup; RS/CSS | P1 |
| R21 | Dock sizing/tooltips | 5% width; four Material Symbols; custom hover labels | 64px; substitute SVG shapes/native title | PARTIAL | O:626–678; S:152–157; FS:25–34; CSS:14 | Correct icon paths/tooltip/width; FS/CSS | P2 |
| R22 | Narrow viewport | Below md Desktop View Required | Narrow three-pane layout and wrapping header | WRONG | O:686–691; CSS:68 | Explicitly retain desktop requirement or document approved native adaptation; RV/CSS | P2 |
| R23 | Select PDF text | Mouse-up/rAF, trimmed >=3 chars | Captures selected text and normalized range rectangles | ENV-GATED | P:419–454; PV:22–32 | Prove multiline/page ownership and dismissal in DSH; PV | P0 |
| R24 | Position selection toolbar | Anchor above selection, below if needed, clamp8px, arrow | Anchored viewport toolbar exists; old arrow/clamp/timing still differ | PARTIAL | P:354–416,724–836; RV:51; CSS | Reconcile exact pane-local geometry, clamp, arrow and outside timing | P0 |
| R25 | Yellow highlight | #ffeb3b selection action | Matching yellow action implemented | ENV-GATED | P:752–756; RV | Prove select/toggle/reopen at two zoom levels | P0 |
| R26 | Red highlight | #ff1744 selection action | Matching red action implemented | ENV-GATED | P:759–763; RV | Prove select/toggle/reopen at two zoom levels | P0 |
| R27 | Cyan highlight | #00e5ff selection action | Matching cyan action implemented | ENV-GATED | P:766–770; RV | Prove select/toggle/reopen at two zoom levels | P0 |
| R28 | Underline | Red2px underline, persistent type | Type-aware red underline is stored and rendered | ENV-GATED | P:780–784,698–711; ADS; PV; RV | Prove create/render/reopen at two zoom levels | P0 |
| R29 | Toggle existing annotation | Hit same type/color → delete overlapping annotation | Matching type/color overlap toggles through local records | ENV-GATED | P:200–251; RV; ADS | Prove overlap tolerance and restart behavior | P0 |
| R30 | Erase selected annotations | Delete all overlapping rects with2% tolerance | Eraser removes overlapping local annotations | ENV-GATED | P:529–608; RV; ADS | Prove parity tolerance and recoverable delete failure | P0 |
| R31 | Copy selection | Clipboard + execCommand fallback;1.5s toast; clear selection | Clipboard plus execCommand fallback exists; copied toast differs | ENV-GATED | P:504–518,850–855; RV | Prove host permission/focus behavior and restore the contract-required toast | P0 |
| R32 | Close selection menu | Close button clears range/menu | Close and Escape dismiss the native menu | ENV-GATED | P:611–614,818–822; RV | Prove clear-range/focus behavior in host | P0 |
| R33 | Outside-click dismiss | Outside mousedown closes; inside delay200ms | Only viewport mouse-up/page change clears | PARTIAL | P:478–499; PV:40; RV:25 | Port contract-required scoped outside listener and 200ms inside timing | P0 |
| R34 | Quote to notes | Text + originating page; switches/unminimizes Notes | Immutable selected page/text now switches to Notes, but editor/card semantics differ | PARTIAL | O:161–174; P:520–527; RV; NS | Preserve rich quote insertion/card/autosave behavior | P0 |
| R35 | Highlight rendering | Normalized rects, multiply opacity1 or 2px underline | Percentage overlays render highlight or underline by page | ENV-GATED | P:696–715; PV; CSS | Prove geometry/compositing at two zoom levels and reopen | P0 |
| R36 | Annotation persistence | Fetch paper/user/source; optimistic create ID replacement/rollback | Local type/color/rect records persist; source namespace and rollback remain incomplete | PARTIAL | P:94–113,294–323; RV; ADS | Preserve translated source and recoverable mutation failure | P0 |
| R37 | Original/translation page jump events | Source-specific events scroll actual page | No original jump listener | MISSING | P:457–475; PV | Route quote/bilingual jumps to original page; PV/RV | P1 |
| R38 | Notes initial list | List-first cards with new-card affordance | Always list plus blank editor | WRONG | N:646–813; NS:33–39 | Separate list/editor views; NS/CSS | P1 |
| R39 | New note | Immediately create API row and open editor | Unsaved local blank draft until Save | WRONG | N:270–303; NS:23–30 | Create durable note immediately; NS | P0 |
| R40 | Open note | Card opens full editor | Button loads textarea beside list | PARTIAL | N:305–308,766; NS:22 | Restore editor navigation; NS | P1 |
| R41 | Return from editor | Back arrow to note cards | No back/list mode | MISSING | N:825–830; NS | Add return action; NS | P1 |
| R42 | Edit note title | Large title field; updates HTML title metadata | Small labeled input | PARTIAL | N:310–355,874–886; NS:35 | Restore field and compatible persistence; NS | P1 |
| R43 | Title Enter | Focus beginning of editor | No key handler | MISSING | N:878–883; NS:35 | Restore Enter focus; NS | P2 |
| R44 | Rich note editing | Tiptap StarterKit headings1–3, typography, link/text style | Plain textarea | WRONG | N:150–177; NS:6,36 | Adapt existing rich editor, HTML format supported; NS/ADS | P0 |
| R45 | Note autosave | Debounce1s, saved/saving badge | Manual Save; unmount loses draft | WRONG | N:310–355,912–926; NS:24–39 | Debounced durable updates + flush to avoid loss; NS | P0 |
| R46 | Note selection bubble | Tiptap BubbleMenu fixed top, width tracks container | None | MISSING | N:890–907; NS | Port menu and ResizeObserver; NS | P1 |
| R47 | Pen black | Set #1a1a1a | None | MISSING | T:18–23,79–84 | Port toolbar; NS/shared editor | P1 |
| R48 | Pen red | Set #e74c3c | None | MISSING | T:18–23,79–84 | Port toolbar; NS/shared editor | P1 |
| R49 | Pen blue | Set #3b82f6 | None | MISSING | T:18–23,79–84 | Port toolbar; NS/shared editor | P1 |
| R50 | Pen green | Set #22c55e | None | MISSING | T:18–23,79–84 | Port toolbar; NS/shared editor | P1 |
| R51 | Note yellow highlighter | Toggle #FFF3BF | None | MISSING | T:27–32,87–99 | Port toolbar; NS/shared editor | P1 |
| R52 | Note green highlighter | Toggle #D3F9D8 | None | MISSING | T:27–32,87–99 | Port toolbar; NS/shared editor | P1 |
| R53 | Note purple highlighter | Toggle #E5DBFF | None | MISSING | T:27–32,87–99 | Port toolbar; NS/shared editor | P1 |
| R54 | Note pink highlighter | Toggle #FFD8E4 | None | MISSING | T:27–32,87–99 | Port toolbar; NS/shared editor | P1 |
| R55 | Underline note text | Toggle underline | None | MISSING | T:179 | Port toolbar; NS/shared editor | P1 |
| R56 | Strike note text | Toggle strike | None | MISSING | T:187 | Port toolbar; NS/shared editor | P1 |
| R57 | Bold note text | Toggle bold | None | MISSING | T:195 | Port toolbar; NS/shared editor | P1 |
| R58 | Increase note font | +2px, max36 | None | MISSING | T:102–104; extensions/FontSize.ts:11–14,52–57 | Port extension; NS/shared editor | P1 |
| R59 | Decrease note font | -2px, min12 | None | MISSING | T:106–108; extensions/FontSize.ts:58–63 | Port extension; NS/shared editor | P1 |
| R60 | Manage notes | Selection mode/checkmarks/count | No management mode | MISSING | N:63–66,663–695,766–779; NS | Port selection state; NS | P1 |
| R61 | Delete selected notes | First click asks confirmation, second deletes selected API rows | One active note immediately deleted | WRONG | N:625–644; NS:32 | Restore batch/two-step semantics; NS | P1 |
| R62 | Cancel management | Clear IDs and confirming state | None | MISSING | N:677–684; NS | Port cancel; NS | P1 |
| R63 | Notes card summary/date | Title, excerpt100 chars, date, hover decoration | Title and quote/ordinary label | PARTIAL | N:85–105,788–802; NS:34 | Restore cards/copy/date; NS/CSS | P2 |
| R64 | Export note PDF | Actual jsPDF download; progress overlay; failure alert; cleanup | None | MISSING | N:358–609,841–844; NS | Adapt export without changing content; NS | P1 |
| R65 | Quote into active note | Insert at editor cursor; create note only if no active note | Always resets active and replaces draft | WRONG | N:181–235; NS:18–20 | Append atomic quote at cursor; NS | P0 |
| R66 | Click quote page | Page chip emits original PDF jump | Static blockquote text | MISSING | Q:35–54; NS:37 | Clickable page navigation; NS/RV/PV | P1 |
| R67 | Delete quote block | Hover close deletes only quote node | No quote-specific action | MISSING | Q:58–65; NS:37 | Port quote node controls; NS | P1 |
| R68 | Quote HTML round trip | data-text/data-page preserve attrs and old tag support | Plain content plus one separate quote | WRONG | Q:91–156; ADS:3; NS | Preserve multiple rich quote nodes; NS/ADS | P0 |
| R69 | Notes loading/empty | Loading flag and list new-note card, decorative grid | No loading state; editor visible on empty list | PARTIAL | N:60,81–113,646–735; NS:15,33–39 | Restore list states; NS/CSS | P2 |
| R70 | Bilingual scroll coupling | Left/right page callbacks with100ms loop guard | No PDF scroll callback/sync | MISSING | O:50–82,525–532; PV:12–20 | Coordinate translation audit; PV/RV | P1 |

## Important component contracts

### PDFViewer

Inputs: pdfUrl, paperId/userId, source original|translated, onQuote/onPageChange, optional external scale/onScaleChange, hideToolbar/onNumPagesChange (P:22–34). State: page count/current page, internal scale1, load/error, annotation array, toolbar selection geometry, boundary-adjusted location, copy toast, timed page indicator. Outputs: quote with exact selection page, page synchronization callback, document count callback. Persistence/API: fetch/create/delete highlights via `lib/api.ts:474–501`; create stores content/color and position_data page/type/rects/source. Native ADS lacks source/type. Native delete endpoint exists but is unreachable from UI.

Visual states: zoom disabled at bounds; gray viewport, white shadowed pages;72px toolbar; selection actions hover/pressed styles and arrow; error icon, spinner, timed page toast. Highlight overlays pointer-events:none, multiply, normalized page geometry. Selection:>=3 trimmed chars; rAF after mouseup; retain range on toolbar interaction; outside mousedown closes; copy/quote/add/erase/close clear ranges. No source-defined Escape/arrow/Cmd PDF shortcut handlers found. Lifecycle: remove document listener, intersection observer, jump listener, indicator timer. Original and translated events are disjoint. Legacy known limitation: collection supports multiple page rectangles but create persists only newAnnotations[0] (P:297); do not promise cross-page annotation support absent runtime evidence.

### Reader / ResizableSplitter

Inputs: router paperId/title, paper fetch, authenticated user (account removed by Native authorization). State: active bilingual mode, minimize/fullscreen,50% split width, synchronized page1, source lock100ms. Actions: breadcrumb, four dock features, panel fullscreen/minimize, mouse drag. Outputs: route transition, quote insertion, source-specific jump. Visual states:64px global header,72px pane headers, source loading skeleton, desktop requirement below768px. Persistence: no reader page/zoom restoration implementation found in legacy Reader; Native controller position storage is an enhancement, not a legacy gap. No keyboard drag handler in old S. Native separator gains tabindex but no keyboard behavior; this is an accessibility concern, not evidence of a removed old action.

### InspirationNotesPanel / NoteEditorToolbar

Inputs: paperId/userId, minimize/fullscreen callbacks, imperative insertQuote. State: list/editor, active note, optimistic note records, selection Set, confirming-delete, loading, saved flag, debounce ref, container width. Outputs: list/editor transitions, HTML title+body notes, PDF download, original page jump via quote node. Backend: `lib/api.ts:518–545` fetch/create/update/delete; persisted format html; title stored as initial h1 and separated on load. On editor update, excerpt and optional heading-derived title update, save scheduled1000ms. Note creation replaces temporary ID and catches content typed before response with follow-up update. Lifecycle old cancels save timer on unmount (potential last-second loss in old implementation, do not reproduce loss); Native currently drops all unsaved textarea edits on panel unmount.

Visual states: grid paper list, new-card, date/excerpt cards, hover paper decoration, selected checkmark/count, delete-confirm red button, list/editor72px headers, serif30px title, fixed top selection BubbleMenu, floating saved/saving bottom badge. Errors: old loading errors log; export alerts; save remains unsaved; Native explicit message is permissible improvement but cannot justify losing autosave. Keyboard: title Enter focuses editor start; Tiptap StarterKit/Underline supplies editor commands/shortcuts (runtime exact installed keymap remains ENV-GATED). Toolbar tracks editor selectionUpdate/transaction active marks and colors; text highlight repeated same color removes mark; FontSize default16 range12–36 step2. Quote is atomic, not editable internally, has hover delete and page chip that prevents mousedown stealing editor focus. Persisted HTML parses both data attributes and older quote markup.

## DOM / structure matrix

| Component | Old structure | Native structure | Status |
|---|---|---|---|
| Reader |64px global brand/breadcrumb header → splitter original PDF / middle workspace /5% far-right dock | Whole-reader controls header →54% PDF /8px flow handle /middle /64px dock | WRONG |
| PDF |72px local zoom header → relative wrapper → scrolling all-page document → absolute anchored selection toolbar + floating page fraction | Viewport single Page → fixed screen-bottom selection actions outside viewport | WRONG |
| Notes | List grid OR editor; each separate72px header; editor has bubble toolbar and saved badge | One section title/list/input/textarea/actions | WRONG |
| Quote | Atomic editor node with text, page button and hover remove | Markdown-like textarea content plus separate static blockquote | WRONG |
| Feature dock | Four actual Material Symbols with custom labels, percentage width | Four substitute bundled SVG paths and native title | PARTIAL |

Source metrics are not computed-style evidence: legacy PDF toolbar72px vs Native global60px; split50% vs54%; dock5% vs64px; gap16px vs single page; highlight opacity1 vs.58; selection coordinates within scroller vs fixed bottom18px. Font loading, pixel screenshots and hover/focus rendering still require real runtime. No 0–5 visual score asserted without measurements.

## History, metadata and non-features (avoid invented parity)

- Legacy Reader has no separate reading-history panel, no reader-position restore, and no metadata editor/details panel. `lib/api.ts:178,362–367` exposes paper metadata/figures contracts, but this is not a visible Reader action. Dashboard author/year/title editing/display belongs to Library inventory (`pages/Dashboard.tsx:127–144,714–736,1401–1410`). Do not count abstract/journal/tag editor missing unless another legacy UI entry point is evidenced.
- Native `recordOpened` (RV:30–35; ADS:12–15) and controller getPosition/savePosition are enhancements. They need real restart verification, and unhandled save rejection should be fixed; they cannot retroactively create legacy feature rows. Legacy chat history belongs to Assistant, not reading history.
- Legacy PDF has dead helpers goToPage and resetZoom (P:155–167). No rendered standalone previous/next/jump input, fit, PDF fullscreen or original download controls in P:618–858. Therefore those are not missing old PDF actions. The workspace fullscreen controls are real and inventoried. Export note PDF is real and inventoried.
- Legacy PDF selection does NOT include direct Ask AI or Translate actions: rendered actions are yellow/red/cyan, underline, erase, quote(original only), copy, close. Translation-related selection lives in its own panel; consult translation audit. Do not invent a PDF selection translation button from the request's examples.
- Profile/notification shell duplication is delegated to account/shell inventory. Account settings are intentionally removed; no Reader preference settings found in inspected legacy Reader.

## Remediation contracts / sequencing

1. **Reader (P0/P1), ADAPT**: old continuous all-page reading with pane-local zoom; Native single page and global toolbar; restore continuous viewport, current-page observer, source jumps, bounds. Files PV/RV/RS/CSS. Risk: page observer loops, PDF worker and large-document memory; validate true PDF scroll/text selection and context page updates.
2. **Selection/highlights (P0), EXTRACT/ADAPT**: old anchored eight-action toolbar, type/color/source persistence; current Native has recovered the actions but not full runtime or visual proof. Preserve exact toolbar lifecycle including copy toast and outside-click timing, colors, toggle/erase and normalized geometry. Files PV/RV/ADS plus native repository schema/service. Risk: selected Range loss on clicking, incorrect page/source persistence; validate create/toggle/erase/copy/dismiss/reopen on real PDF at two zoom levels.
3. **Notes (P0/P1), PORT via shared editor**: old list/editor rich HTML,1s autosave, atomic multi-quotes/page jumps, batch confirm delete, export. Native manual-save textarea loses drafts. Reuse/extract old behavior with injected repository rather than wholesale duplicated UI. Files NS/ADS/shared editor/FS/CSS. Risk: HTML data migration, async temporary IDs, unmount autosave loss, unsafe HTML handling. Verify formatting save/reopen, quote append, page jump, deletion and actual PDF download.
4. **Workspace (P1), ADAPT**: restore minimize/fullscreen with dock click return;50/45/5 ratio and exact source iconography; keep native outer shell resizing. Files RS/FS/RV/CSS. Risk: narrow window context frame; real DSH dimensions must be tested.
5. **R2**: skeletons, timed page indicator, note cards/date/copy, source spacing/hover/tooltips and measured typography. Do not mark complete on successful build alone.

This artifact has70 action/state rows. There are no PASS rows: status totals are computed from these rows by the coordinating full matrix, and source-equivalent behavior still needs runtime proof. All findings precede remediation.
