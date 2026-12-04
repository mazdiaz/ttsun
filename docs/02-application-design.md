# Application design — v1.0

Status: working specification updated through Phase 4; visual details remain adjustable.

## Structure
Three primary surfaces: Library (home), Reader, Settings. No marketing landing page or login in v1.

```mermaid
flowchart LR
  J[Jiten CSV] --> L[Local library]
  L --> R[Mining reader]
  R --> M[Migaku extension]
  M --> A[Migaku Memory / Anki]
  S[Settings] --> R
  S --> L
```

## Library
Flat independent collections, like books in Ttsu. Import by file picker or drag/drop; process automatically; remain in library after successful import with a small notification. Default title is filename without extension. Open a collection at last used mode and saved position. Provide search, title/recent/count sorting, grid and list views, rename, delete with confirmation and basic collection statistics. V1 includes generated title-based covers and optional user-provided local cover images (confirmed in Phase 4.2). Users may replace or remove a custom cover without affecting progress. Grouping and automatic cover retrieval remain deferred. Progress represents reading position, not known-word mastery.

States: empty (import affordance), importing (nonblocking where feasible), populated, no search matches, error. No mandatory metadata form.

## Reader
Horizontal initially; vertical later (user reports Migaku handles vertical Ttsu text well). Scroll a continuous list of independent entries within each batch. Plain selectable Japanese HTML paragraphs, no embedded definitions, furigana, translation, status coloring, or manual completion controls by default. Migaku owns vocabulary status. Controls are hidden by default (D13). Provide a discoverable dedicated menu toggle; optional persistent toolbar is proposed. Avoid text click handlers and keep parsed Japanese text intact when toggling controls.

Two modes share settings and UI:
- Sentence: cleaned nonempty unique ExampleSentence values in original first-occurrence order.
- Vocabulary: Word values in original row order, including words without sentences; preserve distinct source rows even if spelling repeats. Display-level word deduplication remains open.

Independent batch sizes and saved entry positions; remember last mode. Full document navigation for content changes is proposed to aid Migaku. Stable addressable page URLs and manual refresh must work. All current batch entries must be present in DOM. Do not virtualize/lazy-load reader text. Previous/next, jump to page, back to library, mode switch, settings, focus mode and position indicator. Restore exact entry after resizing batch. Avoid unintended scrolling during recovery.

Illustrative layout:
```text
< Library     Collection title     Settings
       Sentences | Vocabulary
            Page 2 / 9

       もう覚悟はできている。
       彼女は黙って頷いた。
       窓の外を眺めていた。

       Previous   2 / 9   Next
```
Sample text is illustrative, not sourced from an export.

## Settings
Global settings are accessible from the library; quick reader settings use a side panel (D14), proposed on the right, opened on demand. Alternative layouts and customizable placement are deferred. Adapt panel presentation to narrow screens and preserve the reading anchor and parsed text during appearance changes.

Global preferences: theme (system/light/dark/sepia), Gothic/Mincho fonts, font size/weight, line height, entry spacing, reader width, separate batch sizes, library view and sorting. Auto-save; reset defaults; live appearance preview. CSS-only changes should not recreate parsed text. Per-collection position and last mode persist separately.

Proposed defaults: system theme, Gothic 22px regular, line height 1.8, compact 8px spacing, maximum reader width 900px, 200 sentences or 500 words per page. Adjustable sizes and display-all option with warning about Migaku limits. Focus mode controls must remain discoverable. Keyboard navigation and shortcut assignments require conflict testing.

## UX references and limitations
Aim for Ttsu-like responsiveness, minimalism and local library behavior. Previous chat mockups were illustrative, not working prototypes. Desktop-first development and compatibility testing are confirmed (D15); maintain responsive mobile/tablet layouts from V1. Exact typography, breakpoints, interaction details and accessibility validation remain implementation work. Mobile Migaku availability is platform-dependent.
