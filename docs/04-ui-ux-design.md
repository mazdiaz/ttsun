# UI/UX design — Phase 4

## 4.1 Visual identity — agreed direction

The user selected option A: Ttsu-like classic, rather than a modern card-heavy dashboard. Prioritize familiarity, compact functional controls, fast response, unobtrusive branding, simple outlined icons, thin borders, modest corner rounding, minimal shadows and transitions. Ttsun should remain distinguishable from Ttsu. Japanese reader text takes precedence over decorative UI. Migaku owns word-status indicators.

## Proposed design tokens (not individually approved)

| Theme | Background | Surface | Text | Border | Accent |
|---|---|---|---|---|---|
| Light | #FAFAFA | #FFFFFF | #222222 | #E0E0E0 | #527DA5 |
| Dark | #181818 | #222222 | #DEDEDE | #363636 | #83ABC9 |
| Sepia | #F0E6D2 | #F7EFDF | #514638 | #D4C8B3 | #8B785E |

System theme is the proposed default. Verify contrast, focus states and compatibility with Migaku colors during implementation. Use accent sparingly, not on mineable words.

System sans-serif UI; Japanese Gothic and Mincho font stacks with local/system fonts first. Proposed sizes: application title 24px, section heading 18px, UI text 14px, secondary text 12px, reader text 22px adjustable, line height 1.8. Spacing scale 4/8/12/16/24/32px; toolbar 48–56px; radius 4–6px; borders 1px; reader max width 900px; covers 2:3. These are initial working values subject to accessibility and performance testing.

Branding: use simple Ttsun wordmark initially; no finalized logo or icon. No requirement to copy Ttsu's assets or exact colors.

## 4.2 Library — working specification

Follow the flat bookshelf and import behavior already specified in [application design](02-application-design.md). Proposed compact top toolbar, cover grid with title and position indicator, optional list view, search/sort controls, empty-state import affordance, collection context menu. Use a compact import/settings toolbar; avoid large import banners when populated. Clicking a collection resumes reading; right-click or accessible menu button opens collection actions. Drag/drop and file picker import remain available. Exact placement and responsive behavior are provisional.

### Collection covers — confirmed A+B
V1 supports generated title-based covers plus optional user-selected local images. Import never requires a cover. Proposed implementation: stable background color, 2:3 display ratio, local image storage, validated image decoding and size reduction for large images, replace/remove custom cover to restore generated default. Cover changes do not affect reading position. Automatic Jiten cover retrieval remains deferred.

## 4.3 Mining reader — working specification

Confirmed: reader controls hidden by default (distraction-free mode). Support a discoverable dedicated menu toggle and optional persistent toolbar preference as proposed. Do not bind menu toggles to mineable Japanese text. Showing/hiding controls must not reload, recreate, or otherwise disturb Migaku-parsed text. Ensure keyboard and touch access to controls; exact toggle position, keyboard shortcuts, and overlay behavior remain provisional.

Proposed revealed controls: compact top toolbar (library back, title, settings), sentence/vocabulary selector, bottom previous/next and page jump with position indicator, and quick reader settings side panel. Preserve independent reading positions. Appearance changes affect CSS only; content-changing mode, batch and page navigation use full document loads subject to real Migaku tests. Native Japanese paragraphs remain the primary content. No custom vocabulary-status highlights, definitions or translations.

## 4.4 Settings interface — working specification

Confirmed: quick reader settings use a side panel in V1. Customizable placement and alternative settings layouts are deferred to future versions. Proposed default is a right-hand panel, opened only on demand, with a dedicated close control. On wide screens allow reading text to remain visible for live appearance adjustments; adapt to narrow screens without forcing an unusably narrow reader. Exact width, overlay versus docked behavior, and narrow-screen presentation are provisional.

Global settings are accessible from the library and cover appearance, typography, reader layout, mining behavior, library preferences, data management and about. Quick reader settings expose commonly adjusted theme, font, size, line height, spacing, width and per-mode batch size. Auto-save valid preferences; reset defaults without changing collections or reading positions. Apply appearance via CSS without remounting parsed text, preserve reading anchor when layout changes, and reload only for content-changing settings where needed. Avoid duplicating Japanese sample text inside mineable reader DOM. Keyboard/touch access and focus handling require testing.

## Remaining work

4.5 Responsive design; 4.6 Final design specification. Include accessibility, empty/loading/error states, focus controls and keyboard behavior. Previous chat mockups are illustrative, not implemented. Prioritize stable native HTML reader text and responsiveness over animation. No real Migaku tests yet.
