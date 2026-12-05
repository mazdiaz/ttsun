# Roadmap

| Phase | Status |
|---|---|
| 1 Vision & concept | Specified |
| 2 Application design | Specified |
| 3 Functional requirements | Specified (working draft) |
| 4 UI/UX design | Specified (working baseline) |
| 5 Technical architecture | Specified with Cloudflare Workers Static Assets and MIT for original code |
| 6 Development | Implemented through Phase 6.8 and verified locally |
| 7 Real Migaku compatibility testing | Project owner confirmed Full Power on the updated reader in Brave |
| 8 Deployment | Cloudflare HTTPS preview is live. The owner confirmed hosted Migaku Full Power in Brave. Disposable card saving, live Chrome verification and production approval are pending. |
| 9 UI/UX refinement | Quiet Editorial working direction approved (D21); bookshelf direction approved (D22); reader working direction recorded (D23); quick settings direction recorded (D24); global settings direction recorded (D25); responsive and interaction direction recorded (D26); consolidated [design system](09-design-system.md) approved (D27); [Codex handoff](09-codex-handoff.md) ready; initial redesign branch exists; Figma visual reference established (D28), floating reader controls approved (D29), Figma Revision 4 accepted for correction pass (D30); [Figma reference](09-figma-review.md); first [correction candidate](phase-9-correction-review.md) on the redesign branch; draft PR #1; new CI, rendered review and live Migaku checks pending. Phase 8 release gates remain in effect. |

## Development sequence (proposed)
1. Early technical proof of concept: local import + plain HTML reader + real Migaku parsing and navigation. Use findings to refine architecture before heavy UI development.
2. Implement import/processing and persistence.
3. Implement flat library and resume behavior.
4. Implement both reader modes, pagination, preferences and focus controls.
5. Add error recovery, accessibility and performance checks.
6. Test real desktop Migaku workflow and cross-browser behavior; verify responsive mobile/tablet layouts without requiring mobile extension parity; deploy only after core acceptance checks.

See [development progress](development-progress.md) for implementation and verification results and the [deployment guide](deployment.md) for hosted acceptance and production approval.

## Phase 10 — Feature expansion
Owner approved the four foundational additions after using the updated preview. Implement in this proposed order: 10.1 backup/restore; 10.2 collection-wide search; 10.3 bookmarks; 10.4 vertical Japanese reading. Keep offline/local-first, fast native reader and extension compatibility. Do not add accounts, syncing or unrelated feature expansion. Test each feature independently and obtain hosted approval before deploying. The first backup candidate uses versioned JSON, a 128 MiB cap and non-destructive restore by collection ID with opt-in settings restoration. These are implementation choices subject to owner feedback. Search should reach all entries without parsing chrome; bookmarks should store stable collection/mode/index references; vertical reading requires a separate layout/anchor/Migaku validation pass.

### 10.2 Collection search
Candidate: toolbar search opens a native dialog, scans the active collection in bounded 500-entry reads, matches normalized Japanese/Latin substrings in both modes or a selected mode, shows up to 100 results with an exact match count, and jumps to a precise entry. Same-mode jumps preserve the document, even within the same batch; cross-mode results retain the existing reload behavior. Results use generated previews separate from the native reading region. Search is explicit on Enter/submit, does not require a new IndexedDB store, and remains local. Live Migaku and narrow-width checks remain required.

### Search visibility follow-up
Owner reported difficulty locating a match after jumping. Add one-based collection-wide numbers generated from entry attributes, hidden in focus mode with stable geometry, and underline/background highlights in search previews. The selected reader entry gets an outline and a CSS Custom Highlight API text range, never wrapping/replacing native text. Observe only the marked entry for parser changes, rebuild ranges when the surface text can be verified, otherwise retain the outline. Cross-mode jumps carry the query once via sessionStorage, never URL parameters. Highlight clears on page turn, another result or manual refresh. Number gutter is 40px per side; this slightly narrows reading space on small screens. Live Migaku compatibility and fallback browser behavior require manual acceptance.

### Entry-number gutter correction
Owner screenshots showed three-digit numbers wrapping one digit per line both with and without Migaku. Explicit non-wrapping max-content width, a five-character minimum, right alignment, horizontal writing and first-line centering correct the absolute-positioned pseudo-element's shrink-to-fit sizing. Reserve 44px per side (4px more than before) to fit five digits. Regression checks inspect computed label width, single-line height and overflow at 320, 1440 and 1920px. No changes to the native Japanese text or search logic.

### 10.3 Bookmarks
Bookmarks are collection-scoped stable mode/index/timestamp references stored in existing collection metadata (no database upgrade). Toolbar opens a modal with the current entry number prefilled, editable to save any entry in the active mode. The list shows both modes newest first, 50 per page, and supports exact jumps and removal. Up to 1,000 per collection; no duplicates. Bookmark attributes update the number gutter without adding Japanese descendants. Normal deletion removes metadata, and version 1 backups include optional validated bookmark records; old backups remain readable. Existing collection IDs still skip restore. Same-mode jumps remain reload-free, cross-mode reloads retain the current behavior. Fixture-only reader has no bookmarks. Mobile library button becomes icon-only at <=400px and gutter increases to 52px to fit marked numbers. Actual Migaku verification remains outstanding.

### Quick bookmark interaction
Owner requested a less clunky bookmark action on the entry-number gutter. Hover reveals an outline diamond; click toggles the saved state, with a filled marker for saved entries. Hover itself never writes. Delegated pointer/click handling uses the existing generated labels; no per-entry DOM buttons or text wrappers. Only the number gutter is interactive, and focus mode hides it as before. Keyboard users retain the accessible bookmark dialog. Storage updates use existing transactions; errors are surfaced outside the reading flow. Performance is expected to remain lightweight, but live Migaku compatibility and actual interaction timing remain unverified.

### 10.4 Vertical reading
Owner approved optional vertical reading after the quick-bookmark refinement. Native CSS vertical-rl on the same unmanaged reading main; traditional right-to-left columns, wheel-to-horizontal scrolling, reversed batch-arrow direction and fixed toolbar reserve. Scroll tracking and exact entry restoration use the right reading edge rather than the top edge; switching orientation changes only layout, not Japanese descendants. Entry numbers/quick bookmarks move to a horizontal top gutter. Global and quick Appearance offer Horizontal/Vertical; horizontal is default, existing Reader width becomes maximum Column height in vertical mode, and line height controls column spacing. Shared width setting affects both orientations; each entry reserves at least 44px in vertical mode so its number does not overlap the next. Existing backup v1 files default to horizontal, new files include orientation. No database upgrade. Mobile native horizontal panning, desktop wheel and search/bookmark/page tests included. Real Migaku annotation and popup compatibility must be verified by owner; no hosted deployment without approval.

### Phase 11.1 — Study mode
User approved a mobile-first third mode combining target vocabulary, kana, CSV definitions and example sentence. Use the stored vocabulary rowIndex to read original sourceRows (preserve duplicates and original marked sentence forms). Existing Jiten fixtures use Word, ReadingKana, Definitions and ExampleSentence; recognize a few common aliases, omit absent fields, never generate translations. Study is an independent horizontal route (/study/?id=…) accessible from the reader; native mining paragraphs and modes remain unchanged. Page size 25; search all fields in bounded 250-row chunks with all result indices and paginated rendering; bookmark-only filter and shared vocabulary bookmarks. Reveal/hide fields globally with localStorage, save unfiltered study entry independently in collection metadata (included and validated in v1 backups; older backups optional). Search/bookmark filters don't overwrite study progress. No schema migration, SRS, network API or dictionary. Heading, controls and cards mobile-first; actual phone/Migaku verification outstanding. Field visibility settings are local-only and not currently in backups.

### Study reading chrome and compact meanings
Owner requested background-only highlights, shorter definition previews, bottom controls consistent with the mining modes, an empty Migaku toolbar clearance at the top, and compact #1, #2, #3 card labels. Keep the same Study card list, with up to three clearly separated senses and a 180-code-point preview for ambiguous/long fields; show full original definitions on demand and collapse independently. Commas are not treated as sense separators. Search continues to include full definitions. Study now has a fixed bottom two-row toolbar, collapsed/focus states, page jump, refresh, bookmark filter and bottom-accessible settings/search side panels; reserve 68px at the top and stable bottom space across chrome states. Study stays horizontal. Actual extension interaction is not yet verified.
