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

## 4.5 Responsive design — confirmed desktop-first

Desktop is the primary development and Migaku compatibility testing target (D15). Keep responsive mobile and tablet layouts from V1, but do not require mobile extension parity or delay the desktop release for platform-specific mining support. One responsive application, not separate device-specific apps.

Proposed responsive behavior: adaptive bookshelf grid with consistent cover ratios; file picker and accessible collection menus on touch devices; reader width constrained to available space, no unintended horizontal overflow, preserve selectable Japanese text and reading anchor on resize. Desktop side panel should leave a usable reading area; narrow screens may use an overlay or full-width panel without unmounting reader text. Support portrait and landscape. Exact breakpoints, panel dimensions and keyboard shortcuts remain implementation decisions.

## 4.6 Final design specification — working baseline

Phase 4 planning is complete at working-specification level: classic Ttsu-inspired visual direction, flat bookshelf with generated and optional custom covers, horizontal sentence/vocabulary reader, hidden-by-default controls, on-demand settings side panel and desktop-first responsive layout. See application design and functional requirements for behavior.

Implementation acceptance includes accessible keyboard/touch controls, focus handling, empty/loading/error states, responsive overflow checks, contrast testing, independent session recovery and real Migaku parsing tests. Proposed tokens, precise control placement and interaction details can be refined during prototyping. Previous chat mockups are illustrative, not implemented; no real Migaku tests yet. Next: Phase 5 technical architecture.

## Phase 9 — Quiet Editorial refinement

D21 establishes the working design direction: warm paper-like neutrals, muted sage accents, restrained editorial headings, system-first UI typography, native Japanese text, consistent outline icons and modest rounding. Keep Ttsu as the behavioral reference. Refine rather than replace the current functional implementation. Exact tokens and layouts are not yet approved. Proposed light palette: canvas #F5F3EE, surface #FDFCF9, border #DCD8CF, accent #52695E, ink #292D2A. Dark and sepia themes remain supported; contrast and actual Migaku overlays must be checked before implementation approval.

### Bookshelf direction — approved (D22)

Retain flat grid/list library, original import workflow, generated and optional local custom covers, search/sort, collection management and independent reader positions. Prioritize the covers rather than enclosing every book in a dashboard card. Refine existing stable generated palettes, title typography, spine/border and subtle shadow; do not invent subtitles or fetch artwork. Consistent 2:3 crop, full accessible title and visible management affordance. Use a compact wordmark/settings/import header, library title and collection count, search and grouped sort/view controls. Keep grid comfortable on desktop and responsive on narrow screens; do not stretch sparse collections excessively. Show last-mode saved position and clearly distinguish reading progress from mastery; no fabricated percent-complete learning metric. Retain list view, useful empty/no-results states, drag/drop, local storage information and accessible management dialog. Prefer small transitions only on chrome and respect reduced motion. Owner approved the screen direction on 2026-12-05. Working sizing: library max width approximately 1200px, cover widths 150–180px, grid gaps 24–32px, two columns on mobile where space permits. Warm welcome empty state with clear CSV import and a local-storage explanation. Exact dimensions, palette contrast and responsiveness remain subject to implementation verification. No application code changes in this planning step.

Phase 9 design work may proceed alongside Phase 8 acceptance; it does not grant production approval. Review and approve each screen before Codex implementation, then verify UI/accessibility and real Migaku regressions.

### Phase 9.4 mining reader — working direction (D23)

Preserve horizontal single-column native Japanese text, continuous entries, full-document navigation for mode/page/batch changes, independent mode positions, CSS-only appearance adjustments, stable parsed descendants and existing focus mode. Use a continuous quiet paper-like reading canvas, no decorative cards/dividers or fabricated word highlighting. Keep original adjustable typography and layout defaults (22px Gothic, line height 1.8, 8px entry spacing, 900px max width, system theme); exact visual tokens still provisional.

Default: minimal header with library return and dedicated accessible controls toggle; expanded reader chrome hidden on entry. Expanded: top bar with collection title, saved entry indicator, focus and appearance actions; bottom bar with sentence/vocabulary selector, previous/next, page jump and clearly labeled reading-position progress (not learning mastery). Appearance controls open the existing right-hand settings panel on demand rather than requiring it for routine page navigation. Preserve existing focus mode with accessible exit control. No new global keyboard shortcuts without Migaku conflict review. Use existing navigation/position and persistence logic. Chrome opening/closing must preserve text node identity and reading anchor; ensure footer never obscures mineable text, Migaku popups or last entry, and account for occupied viewport in anchor calculations. Adapt bars and side panel on narrow screens, ensure keyboard/touch access, tooltips/labels and reduced motion. Owner continued with this reader direction on 2026-12-05. Page indicator opens a page jump control. Exact sizing, responsive behavior and Migaku overlap checks remain implementation acceptance items; no implementation authorization or production approval.

### Phase 9.5 quick settings panel — working direction (D24)

Retain on-demand right-hand side panel (D14), accessible close and focus restoration; appearance tab default, mining tab for batch settings. Proposed width 320–360 CSS px desktop; scroll panel independently when needed, no viewport overflow. Wide layouts leave usable reading space; narrow screens can use overlay/full-width panel without unmounting Japanese text. Panel opening, closing, tab changes and layout adjustments preserve anchor and parsed DOM identity; never intercept Migaku text interactions. No duplicate Japanese sample strings in mineable reader DOM; evaluate whether Japanese font tile labels outside reader affect Migaku stats, use non-Japanese labels/visual indicators if needed. No new global shortcuts.

Appearance: four theme tiles (system, light, dark, sepia), two font choices (Gothic/Mincho), font weight segmented choices (400/500/600), labeled range controls with current value and keyboard access for font size 14–40px step 1, line height 1.2–3.0 step 0.1, entry spacing 0–40px step 2, reader width 400–1600px step 100. These are existing validated preferences, not new ranges or defaults. Immediate CSS updates without remounting/reloading; coalesce slider updates as needed to avoid excessive synchronous writes/anchor work, persist final valid values and report save failure. Preserve saved values, defaults and preference format. Use shared controls with global settings.

Mining tab: existing independent sentence/vocabulary batch options 10, 25, 50, 100, 200, 500, 1000 and All entries. Defaults 200/500. Explicit Apply only when changed; warn about parsing load for All, indicate active-mode reload and preserve anchor; inactive-mode changes follow existing behavior. Never trigger reload merely by moving a control or switching tabs. Show saved/unsaved/error states honestly. Keep existing fixture limits and no new mining algorithms, dictionary or extension integrations. Owner continued with the quick settings direction on 2026-12-05. Exact control styling and dimensions remain subject to validation. No code changed.

### Phase 9.6 global settings — proposed, pending review

Use a dedicated settings route with a restrained category navigation on desktop (Appearance, Mining, Library, Data & storage, About); return to library from compact header. On narrow screens collapse navigation into accessible wrap/stacked tabs or a category selector; no horizontal overflow. Use shared Quiet Editorial tokens and appearance/batch controls from Phase 9.5, one preference store, no new defaults or schema. Default category Appearance. Show live synthetic Japanese preview only on the global settings page, using existing CSS typography/theme and available-width preview; explain width is capped by preview space. Keep controls for all existing validated ranges and options. Auto-save appearance and library preferences with accurate success/error feedback; explicit Apply for independent batch sizes, existing All warning. Global settings batch changes affect subsequent reader opening, no unrelated reload. Preserve uncommitted batch choices during category navigation or clearly warn before discarding. Library category retains saved grid/list and existing sort options. Data & storage shows browser-reported usage/quota estimates and persistence status, offers existing explicit persistence request, explains storage is browser-profile-and-origin-specific, not backup, advises retaining original CSV files; no backup/export/clear-all action added in this phase. About shows real app version, project/source link, MIT and upstream notices, not fabricated release metadata. Reset settings is an explicitly labeled action with confirmation, restoring existing appearance/batch/library defaults only, never deleting collections, covers or positions. Maintain existing error and accessibility behavior, accessible labels and keyboard navigation, visible focus and responsive layout. No account, cloud sync, additional data management or preference changes in scope. Design proposal only; production approval and implementation remain separate.
