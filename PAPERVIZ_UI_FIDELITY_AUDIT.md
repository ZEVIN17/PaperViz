# PaperViz UI Fidelity Audit

## 1. Executive Summary

Old PaperViz Web is the visual ground truth. This audit compared its runnable Vite surface, its Dashboard/Reader source, `FRONTEND_DESIGN_RULES.md`, and the actual native DSH surface before remediation. The native palette was directionally correct but still showed development scaffolding, used the wrong font precedence, and simplified tactile primitives into generic controls. P0/P1 remediation restores component fidelity without importing Mimir CSS, mounting the old app, or reintroducing Tailwind/CDN runtime.

DSH uses a panel-relative frame; this is a perceptual/component audit, not a browser-viewport pixel copy.

## 2. Old Web Visual Baseline

Evidence: live Vite Web at 1280×720; `index.html`, `pages/Dashboard.tsx`, `pages/Reader.tsx`, and `components/reader/ReaderPanels.tsx`.

| Element | Old Web baseline |
| --- | --- |
| Canvas | `#f5f0e6`; 2% paper noise only on broad paper surfaces |
| Header | 65px; `rgba(245,240,230,.7)` glass; display logo 20px/700 |
| Type roles | display: `Noto Serif SC`, `Newsreader`; UI: `Noto Sans SC`, `Inter` |
| Resin button | 36px compact/56px hero; 9999px radius; 135° caramel gradient; inset white 1px plus two warm shadows |
| Folder card | 3:2; 12px left spine; asymmetric 4px/16px edge; paper label |
| Paper card | 3:4; 6px spine; 2px/8px edge; `2px 4px 16px rgba(0,0,0,.08)` shadow; centered serif title |
| Reader | 64px toolbar; 30–70% splitter; about 64px dock; 44px icon controls/20px rhythm |

## 3. Native Current State

Before remediation, live DSH reported: 99px header with `Native DSH Plugin`; 30px Georgia-first title; 40.5px, 8px-radius upload button; 40px generic icon control; 220px-min-height paper card; and 48px content inset. After remediation, the same host reports: 65px warm-paper header; 22px/700 Noto Serif-first title; and 36px/999px upload button with the legacy resin shadow/highlight.

## 4. Token Gap

| Priority | Before | Restoration | File |
| --- | --- | --- | --- |
| P1 | `Georgia`/system UI precede brand fonts | Noto Serif/Newsreader and Noto Sans/Inter lead semantic stacks | `src/client/PaperVizPanel.module.css` |
| P1 | only 12/16/20/32 spacing | shared 4/8/12/16/20/24/32 scale | same |
| P1 | generic 3px/8px resin shadow | source-equivalent inset 1px + 4px/6px and 2px/4px ambient shadows | same |
| P2 | no native dark-theme evidence | no speculative theme redesign | deferred |

## 5. Typography Gap

| Priority | Component | Old | Native before | Fix |
| --- | --- | --- | --- | --- |
| P1 | Product title | display role; 20px/700 nav mark | Georgia-first; 30px/700 | Noto Serif-first; 22px/700/28px, -0.02em panel equivalent |
| P1 | Actions | Noto Sans/Inter | system UI-first | Noto Sans/Inter-first, 14px/700 |
| P1 | Paper title | display 20px/700 centered | 18px/700 lower-aligned | 19px/700/1.35 centered plus separator |
| P2 | Assistant greeting | rich legacy session/welcome treatment | runtime-only native state | feature migration, not fabricated by CSS |

## 6. Spacing / Geometry Gap

Legacy repeats 4, 8, 12, 16, 20, 24, and 32px. Native had uncontrolled 5/7/9/10/14/18/28/48px primitive values. P1 consolidates panel content (32px), header inset (24px), card padding, and feature-panel padding on the shared scale. The native header is now 65px, matching the observed Web navigation height.

## 7. Button Gap

| Priority | Old | Native before | P1 restoration |
| --- | --- | --- | --- |
| P1 primary | 36px compact, pill, resin/highlight/shadow, lift/press | 40.5px, 8px radius, generic gradient | 36px minimum, 999px, exact source material, -1px hover/1px press |
| P1 icon | 36–44px quiet circular control | 40px/21px visually heavy | 36px centered/19px glyph, paper hover |
| P2 secondary | selective frosted caramel | lightweight text action | no unsupported new action flow added |

## 8. Card / Surface Gap

Project cards were generic 12px rectangles; paper cards had color but not the legacy 3:4 reading-object ratio. P1 restores 3:2 folder objects with a 10px spine, asymmetric corner, off-white label and quiet 5px shadow. Paper cards now use `aspect-ratio:3/4`, a 6px spine, asymmetric edge, old-Web-strength shadow, centered title, separator, and scoped noise. The only broad noise pseudo-element is on the panel at 4.5% opacity; it never overlays PDF or messages.

## 9. Icon Gap

| Priority | Gap | Status |
| --- | --- | --- |
| P1 | Dock had boxed two-character labels; Web has 44px icon controls | restored 42px quiet affordance geometry in 64px dock |
| P2 | Text glyphs (`↻`, arrows, `×`) do not share Web Material family | defer pending bundled/licensed vector asset; CDN is prohibited |

## 10. Library Layout Gap

The legacy dashboard is a dense 3:2 project row and 3:4 paper grid with 20–40px gaps. Native now follows those object ratios at panel-relative widths: project tracks have a 220px lower bound/20px gap; paper tracks 170px/20px. It does not copy the legacy full-browser 48–96px gutter into the smaller dialog.

## 11. Reader Layout Gap

| Priority | Old | Native before | P1 restoration |
| --- | --- | --- | --- |
| P1 toolbar | 64px product rhythm | 52px generic bar | 60px warm-paper toolbar, serif 17px title, 30px actions |
| P1 splitter | thin warm divider and grip | 9px divider/3px grip | 8px divider/4px × 36px grip |
| P1 dock | about 64px, 44px controls | 56px small boxed labels | 64px, 42px quiet affordances/20px rhythm |
| P2 PDF surround | neutral gray and page shadow | materially similar | unchanged to preserve reading area |

## 12. Assistant Gap

P1 restores 12px message cards, a paper/inset user surface, restrained cinnabar assistant edge, and a warm-paper 12px-radius composer at 14px/1.5. Native lacks legacy session-list and richer welcome state because those are product migrations, outside this visual-only pass.

## 13. Translation Gap

P1 shares the resin action primitive with instant translation and restores a 3px cinnabar paper strip for source text. Source/target hierarchy, page status, and gated whole-document status remain unchanged. Paragraph alignment and full bilingual-document view are P2/feature-gated.

## 14. Interaction / Motion Gap

Old Web uses a 300ms surface response with `translateY(-1px)` and pressed downshift. Native retains its scoped 180ms transition but now restores lift, warm-shadow expansion and pressed response on cards/actions only. No decorative infinite or reader-disrupting motion was added.

## 15. Material / Depth Gap

P1 restores warm paper, low-alpha caramel border, inset paper edge, restrained ambient shadow, paper spine, and one large-surface noise layer. It adds no cold white, hard black outline, blanket glass, or stronger-than-source dashboard shadow.

## 16. Priority Fixes

### Completed P0

1. Removed `Native DSH Plugin`: development scaffolding that breaks product identity. The header now has only PaperViz mark/name and the required close control.

### Completed P1

1. Corrected semantic typography, spacing/radius/shadow tokens.
2. Recreated the Amber Resin compact button and quiet icon button.
3. Restored folder/paper-card material and proportions.
4. Restored panel/Reader toolbar, splitter, and dock density.
5. Restored assistant/translation paper surfaces and actions.

### Remaining P2/P3

1. P2: replace text glyphs with bundled/licensed native vector icons; do not add a CDN font.
2. P2: capture authenticated populated Library/Reader/Assistant/Translation states when a real DSH fixture/session exists.
3. P2: legacy Assistant welcome/session-list and whole-document bilingual UI require functional phases.
4. P3: host dialog outer chrome can only be tuned through a supported DSH extension point; Host CSS will not be modified.

## Evidence and Scope

Live measurements were collected from old Vite Web and real `@deepseek-ai/dsh@0.1.2-rc.1` at 1280×720. The real native after-state verifies one dialog, 65px header, corrected brand stacks, resin button geometry, close/reopen, and no console warnings/errors. The refreshed DSH profile currently has zero local papers, so populated Reader/Assistant/Translation screenshots are environment-gated rather than fabricated. All changes use scoped CSS Modules; no iframe, WebView, Tailwind runtime, legacy router/Auth/backend coupling, Mimir source, or DSH Host source changed.

## Phase 5.6 Structural Fidelity Corrections

The native shell formerly used a fixed `inset: 8vh 9vw` rectangle. It now owns a centered, session-persistent `width`/`height` pair: default `80vw × 80vh`, clamped to the actual 1280×720 DSH viewport at `1024 × 576`; minimum `720 × 480`; maximum viewport minus 32px (`1248 × 688`). The bounds follow the Reader's real 30% PDF minimum, 8px splitter, 160px workspace minimum, 64px dock, toolbar, and usable reading height. Invisible right/bottom hit areas and a restrained 7px caramel corner indicator use pointer capture plus window-level cleanup. No DSH Host selector, overlay, or dialog code changed.

Old Web source `pages/Reader.tsx` defines `Reader → ResizableSplitter → PDF + active right panel + rightSidebar`. Its four 44px/16px/20px-rhythm Dock mappings are `translate/全文翻译`, `edit_note/灵感便笺`, `psychology/研读助手`, and `visibility/论文视界`, with a caramel active state, quiet-gray paper-hover default, and tooltip. Native before: `FeaturePanelHost` owned the active state and rendered duplicate text tabs inside the workspace, while `FeatureDock` was non-interactive two-character labels. Native after: `ReaderView` owns the UI binding, `FeaturePanelHost` renders content only, and the independent 64px rail owns selection. Bundled Material-style vectors preserve source icon identities without a CDN or Host font dependency.

Real DSH mouse QA at 1280×720: right edge `1024 → 1075 → 1001px`; bottom `576 → 621px`; corner clamp `720 × 480px`; close/reopen retained `720 × 480px`. Reader PDF, dock, Translation and Assistant rendered; Assistant set `aria-pressed=true` without duplicate workspace navigation. The pre-existing Reader splitter was made robust with pointer-capture/window cleanup and physically moved `x=676.875 → 716.875px`. Browser console: zero warnings/errors.
