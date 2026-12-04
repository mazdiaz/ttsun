# Functional requirements — v1.0 draft

Status: working specification updated through Phase 4; no implementation verified.

## FR-01 Import
- Accept Jiten CSV from picker or drag/drop. No manual field mapping for standard export.
- Parse CSV with quoted commas, escaped quotes, embedded newlines and UTF-8/BOM support. Validate headers and meaningful rows; Word required, ExampleSentence optional for vocabulary-only use. Reject unusable/empty files with actionable errors.
- Preserve original rows and all available metadata; tolerate missing optional columns.
- Use filename as default editable collection title; assign unique ID, import date. Import atomically, retain previous collections on failure, report storage errors.
- Identical import: offer existing collection or independent copy; no silent overwrite. Stay in library, show lightweight success notice and counts.

Jiten sample header names discussed: Word, ReadingFurigana, ReadingKana, Occurences, ReadingFrequency, PitchPositions, Definitions, ExampleSentence, JmDictWordId. Preserve the source spelling of headers. Validate against real exports before shipping.

## FR-02 Processing
Process once at import, cache derived lists. Sentence cleaning: remove Jiten paired double-asterisk target markers and trim edges; preserve Japanese punctuation, wording, kana, kanji, quotations and conjugation. Do not rewrite or generate sentences. Skip empty sentences. Deduplicate by exact cleaned text, retaining first occurrence and source associations. Preserve CSV order (user typically uses Jiten top deck frequency filter and deck frequency sort). Vocabulary: trim Word, skip empty values, retain original rows/order and ambiguous homographs. No extra frequency filtering required in v1. Render data as text, never executable HTML.

Prior planning reported a reference export with 3,062 rows, 9 columns, 2,790 nonempty sentence entries, 272 missing sentences, 1,692 unique cleaned sentences, 1,098 repeated sentences, and 3,047 distinct written words. These are prior observations, not reverified for this commit; reproduce against the private sample before using as acceptance counts. The source file is intentionally excluded from this public repository.

## FR-03 Library
Open library at root. Flat collections, grid/list, search/sort, open/resume, rename, delete confirmation. Import and remain in library. Store source filename, title, unique ID, timestamps, original rows, derived lists, positions per mode, last mode. V1 supports generated title-based covers and optional local custom cover images. Proposed implementation validates and downsizes images as needed; replacement or removal preserves collection data and reading positions. Cover import is optional; reset restores the generated cover. Deleting one collection must not affect others. Library progress is position, not mastery.

## FR-04 Reader
- Native Japanese HTML paragraphs with lang=ja; horizontal reading, continuous scroll per batch.
- Sentence and vocabulary modes, with independent configurable batch sizes and reading positions. Default 200 sentences/500 words (provisional); support smaller/larger batches and all.
- Previous/next, page jump, mode switch, back, focus and settings. Full-page navigation/refresh for changed content proposed; no dynamic text replacement for appearance.
- Reader controls are hidden by default (D13). Provide an accessible dedicated reveal/hide control, without intercepting Japanese text clicks or replacing parsed text. Optional persistent toolbar preference is proposed.
- Save stable entry index (plus optional within-entry offset), not just page. On batch-size change locate the same entry; clamp invalid page/position. Restore mode and position on reopening or refresh. For 1-based position i, batch b: page = floor((i-1)/b)+1.
- Keep all current batch text mounted; no lazy or virtualized reader text.
- Empty mode: explain and offer switching to available mode. Keep unrelated Japanese metadata out of mineable DOM as feasible.
- Proposed keys Esc, Left/Right, Home/End must be tested for conflicts and not intercept typing, selections or extension interactions.

## FR-05 Preferences
Provide global settings from the library and a quick reader settings side panel (D14). Panel opens on demand and closes without losing position or replacing parsed text. Right-side placement is proposed; customizable placement and alternate layouts are deferred. Responsive presentation and keyboard/focus handling require testing.

Global theme, Gothic/Mincho fonts, size (14–40px), weight, line height (1.2–3), entry spacing (0–40px), width (400–1600px), per-mode batch size, library view/sort. Values/ranges provisional. Auto-save valid settings, reset without deleting collections. CSS-only appearance changes; content changes reload. Respect system theme and accessibility; reader remains usable without extension.

## FR-06 Persistence
Local-first storage; IndexedDB proposed for source data, derived lists, metadata and positions; localStorage proposed for small preferences. Store imports transactionally. Save periodically during scroll and on navigation/visibility changes; don't rely on unload. Avoid overwriting saved positions during initial restoration. Schema upgrades must preserve data. Handle blocked/quota/invalid storage visibly. Browser/origin/device-specific data can be cleared or evicted; no cloud guarantee. Backup/restore early follow-up; offline installable PWA later.

## MG — Migaku compatibility contract
MG-01 native HTML selectable Japanese text; MG-02 current batch fully in DOM; MG-03 no reader virtualization/lazy text; MG-04 preserve characters/punctuation; MG-05 stable text nodes after parse; MG-06 refresh recovers position; MG-07 adjustable text load; MG-08 avoid intercepting extension events; MG-09 no conflicting custom word highlighting; MG-10 minimize unrelated Japanese DOM text; MG-11 no dependency on undocumented extension APIs.

## Acceptance tests (not executed)
- Import real local sample and verify row counts, cleaned unique sentences, missing sentence handling, original order, marker removal, and punctuation.
- Synthetic fixtures for quotes/newlines/BOM, duplicate sentences/words, empty or malformed files, malicious HTML-like text, partial columns, duplicate imports and storage failures.
- Correct batching for both modes including empty, last partial batch, exact multiples and display all. Restore same position after changing batch size, mode, refresh and browser restart.
- Rename/delete safely; preferences persist and reset independently; verify no dataset upload.
- Real Migaku browser session: correct sentence/word parsing, known/seen indicators, dictionary popups, card creation, page-level stats, navigation and manual refresh, theme/font changes, long sessions and various page sizes. Test 50/100/200/500/1000 batches and larger only as practical; record browser, extension version, text length, timings and failures. Verify content load timing for local storage, shortcut conflicts and whether reparsing is needed. Extension behavior cannot be guaranteed by HTML alone.
- Performance: measure cold/warm startup, import time, navigation and scroll responsiveness; targets TBD. Prioritize desktop performance and real Migaku compatibility tests (D15); verify responsive tablet/mobile layouts, touch navigation, selectable text, reading-anchor preservation and absence of unintended horizontal overflow. Mobile Migaku parity is not a V1 release gate. No feature should compromise parsing reliability for cosmetic effects.
