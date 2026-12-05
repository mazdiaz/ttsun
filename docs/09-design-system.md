# Ttsun — Quiet Editorial design system v1.0 (approved implementation baseline)

Date: 2026-12-05. Consolidates D21–D27 and the screen directions in [UI/UX design](04-ui-ux-design.md). Owner approved the working baseline and incremental Codex implementation on 2026-12-05 (D27). Hosted preview updates and production promotion remain separate approvals. This document refines D11, not D04–D16 behavior. No app code changed at the approval step. See [Codex handoff](09-codex-handoff.md).

## Identity
Reader-first, warm, calm, book-like but not ornamental. Proposed original simple open-book outline on sage rounded square and Ttsun editorial serif wordmark; small favicon and About usage. Working tagline "A quieter place to read." No imitation of upstream assets, external artwork, font downloads or mandatory new packages. Do not turn the reader into a dashboard.

## Semantic theme tokens
System resolves light/dark from browser preference; retain light, dark, sepia choices, existing preference keys and defaults. Centralize CSS custom properties and map existing reader/library tokens to them; avoid duplicated divergent palettes.

| Token | Light | Dark | Sepia |
|---|---|---|---|
| Canvas | #F5F3EE | #1C1E1D | #EDE3D0 |
| Surface | #FDFCF9 | #262927 | #F6EEDC |
| Decorative divider | #DCD8CF | #393E3A | #CFC0A8 |
| Text | #292D2A | #E3E5E0 | #514638 |
| Muted text | #626B62 | #B1B9B0 | #71604C |
| Accent / focus | #52695E | #A1B8A5 | #765C40 |
| On accent | #FFFFFF | #1C1E1D | #FFFFFF |
| Functional control boundary | #858D82 | #788478 | #8F7B61 |
| Danger text | #98473F | #F0A69C | #92423A |

Use low-contrast decorative dividers only where not necessary to identify controls. Selected state also has check/label/shape and accessible state. Derive hover/pressed/selected backgrounds with contrast-tested tokens, not indiscriminate opacity. Focus ring 2px with offset; test adjacent surfaces. Calculated text/canvas contrast light/dark/sepia: text 12.60/13.21/7.23; muted 4.99/8.33/4.74; accent 5.35/7.91/4.89; on-accent 5.93/7.91/6.22. Control boundary against canvas 3.09/4.29/3.19 and surface 3.34/3.76/3.51. These are palette calculations, not a component audit. Test all states and actual Migaku colors; do not recolor Migaku tokens arbitrarily.

## Typography, spacing and components
System sans UI, Georgia with local serif fallback for wordmark/headings; existing Gothic/Mincho Japanese stacks, no remote fonts. Wordmark 24–28px, page heading 28–32px, section 18–20px, body 14–16px, metadata 12–13px. Reader retains Gothic 22px, weight 400, line height 1.8, entry spacing 8px, max width 900px; all current validated choices preserved. Spacing scale 4/8/12/16/24/32/48px. Radius 6px controls, 8px groups, 12px dialogs, bookbinding corners 2–5px. Desktop controls 36–40px, touch 44px where possible. Non-reader header approximately 56–64px; reader chrome uses bottom controls (D29). Max bookshelf width 1200px, cover width 150–180px at roomy widths, 2:3 ratio, 24–32px gap, responsive. Side panel 320–360px, responsive overlay where necessary. Keep borders thin and shadows restrained. Outline icons consistent stroke ~1.75–2px; prefer local inline SVG or already available implementation, no icon-font/CDN, review licenses if new library proposed. Reuse semantic button, icon-button, theme tile, segmented/radio group, labeled range, select, dialog, notice, progress and section styles. No inert or hover-only actions. Preserve existing semantic labels or update tests to equivalent accessible behavior.

## Screen integration
- Bookshelf: D22; flat cover-first grid/list, compact header, search/sort/view, local custom covers, saved-mode position and clear empty/error/loading states.
- Reader: D23 refined by D29; continuous canvas, no Ttsun top header, floating bottom-corner Library/controls actions, on-demand expanded bottom toolbar, independent mode position, page jump, focus mode, separate appearance panel with bottom close action. No text cards, separators, invented progress or hidden text remount. Keep full-document navigation for mode/page/batch changes. Ensure bars/panel do not cover last entry or Migaku.
- Quick panel: D24; Appearance/Mining tabs; theme tiles, font/weight selectors, sliders for existing validated values, immediate CSS appearance, explicit batch Apply, warning for All; preserve anchor and parsed DOM. Coalesce rapid slider work and commit final value.
- Global settings: D25; categories Appearance, Mining, Library, Data & storage, About; shared controls/store, actual version/license links, settings-only reset confirmation, synthetic live preview only on this route.
- Responsive/interaction: D26; fluid desktop-first, narrow fallback, reduced motion, 120–180ms chrome-only transitions, accurate import stages, native keyboard/touch and error/focus handling.

## Implementation constraints and verification
Keep SvelteKit static adapter, IndexedDB schema, localStorage keys, import semantics, Japanese native paragraphs, independent anchors, route behavior and Migaku workflow. No new backend, accounts, sync, vertical reading, backup, remote fonts or unrelated features. Do not change production configuration or deploy automatically. Keep current acceptance preview and origin stable. Use synthetic data and approved local tests. Record baseline and compare after redesign. Keep all 44 existing app and 4 deployment checks or equivalent expanded coverage; add visual/responsive/state/keyboard/accessibility checks (320/390/768/1024/1440/1920 CSS px, 200% zoom, all themes, long titles, empty/error/loaded cases). Confirm node identity and anchor preservation when chrome changes, rapid sliders and resize; check both modes, page jumps, batch Apply, storage/reload/update retention. Measure actual build size and reader-ready time under comparable conditions; no unsupported performance claims. Capture screenshots for owner review and run hosted real Migaku Full Power tests in Brave and Chrome where available, including stats, popups, real disposable card save with owner approval. No production promotion without explicit approval; Phase 8 gates remain open. Do not claim unexecuted tests passed.

## Sequence
Implement tokens/primitives; bookshelf; reader chrome; quick panel and global settings; responsive and visual regression; staging review. Each step scoped, preserve stable behavior and update development progress. Final token/component choices can be adjusted for accessibility or performance with documented rationale. Logo is a proposed concept, not final registered brand asset.

## Figma visual refinement (D28–D29)
See [visual correction reference](09-figma-review.md) for exact frame IDs and revised reader rules. D30 accepts Figma Revision 4 as the visual implementation baseline, superseding approximate illustrations. Final rendered app acceptance remains open. Reader Option B accepted. Original header variants are archived. The implementation still requires visual and live Migaku regression checks.
