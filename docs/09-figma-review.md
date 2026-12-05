# Phase 9 visual correction — Figma review baseline

Date: 2026-12-05. D28: Figma is the approved visual source of truth (D30); GitHub remains the source for code, behavior, architecture and tests. D29: owner approved Option B, floating bottom-corner reader controls, after reporting the Migaku top bar overlays Ttsun navigation and observing dictionary popups reposition above/below sentences near viewport edges. This supersedes the header layout portion of D23, not the remaining reader behavior. Owner accepted Revision 4 as the implementation baseline in D30 on 2026-12-05. This does not approve the working build, merge or deployment.

## Reference frames
Open [Figma file](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH). Desktop prototype: https://www.figma.com/proto/bN0KcQh7p31vlsM481clmH?node-id=2-99&scaling=scale-down. Mobile prototype starts at 9-249. Inspect editable dimensions, styles and components directly; do not interpret earlier illustrations as exact targets.

| Screen | Node |
|---|---|
| Bookshelf populated / empty / list | 2-99 / 8-207 / 13-877 |
| Reader default / expanded / appearance | 17-662 / 17-686 / 17-727 |
| Reader mining / dark / sepia | 8-229 / 8-303 / 8-377 |
| Page jump / focus / vocabulary | 13-771 / 13-812 / 13-836 |
| Global appearance / mining / library / storage / about | 2-391 / 13-362 / 13-423 / 13-484 / 13-545 |
| Mobile bookshelf / collapsed reader / expanded / appearance / settings | 9-249 / 17-804 / 9-332 / 9-377 / 9-425 |
| Management / delete / reset / component states | 13-606 / 13-658 / 13-710 / 9-486 |

ARCHIVE frames 2-195, 2-248, 2-275 are superseded. Prototype interactions simulate states, not real file operations, sliders, arbitrary navigation, persistence or extension behavior.

## Reader design rules
No Ttsun top header on reader routes. Collapsed: 44px floating Library and controls buttons at bottom corners, desktop inset ~24px horizontal /16px bottom, mobile ~16px and safe-area aware. Expanded: two compact bottom rows containing title, Library, appearance, focus, hide, mode, page navigation and saved entry position; adapt mobile layout. Close settings at bottom of side panel, independently reachable. No controls in the top extension zone. Figma's 64px top blank area is a proposed visual clearance, not a measurement of Migaku height; verify live with toolbar visible and hidden and avoid large permanent blank space. Keep native document scrolling, enough scroll padding for all text including first/last entries and appropriate anchor calculations. Do not hide, detect, manipulate, override or out-stack Migaku's UI using brittle extension internals. No overlay across the entire viewport intercepting mining clicks. Actual user-confirmed popup positioning is encouraging but does not establish collision-free behavior. Test actual top/bottom popups and control accessibility on short and long pages, narrow widths, zoom, theme variants and large fonts. Preserve DOM identity and saved positions.

## Correction pass (authorized by D30)
Continue on existing redesign branch codex/phase-9-quiet-editorial (or its current PR successor; inspect latest branch and PR first). Integrate latest main docs without losing implementation. Do not restart from scratch. Compare actual screenshots side-by-side with Figma at 1440x900 and 390x844, then verify other widths. Address prior review defects: MIT License href must serve real static content; category selected styling must not be overridden by generic quiet-button CSS; editorial covers, labels, visible controls, theme tiles, font previews, segmented controls, styled sliders, preview layout, feedback, and all existing management functions must match approved reference. Audit all real controls with pointer, keyboard and touch; verify sliders persist, no no-op actions, no misleading success states. Document any deviations and why. Follow existing 09-codex-handoff.md regression criteria. Use synthetic data, retain CI, do not merge or update hosted preview or production without separate owner authorization. Return screenshots and test evidence, not just passing CI.

### Correction-pass starting point

At handoff, main contained documentation commit a3217ef and the existing `codex/phase-9-quiet-editorial` branch was at `ad5006ba3e4c9f5d85ccefed47bdcb62f285d7d9`. The GitHub connector returned no open pull requests. Recheck live state before changing anything. Pull latest main documentation into the existing branch without discarding its implementation. Do not create duplicate competing redesign branches. Use the Figma reference frames, not archived reader headers or old illustrative sketches. If Figma access is unavailable, report the blocker rather than guessing the design. Actual browser screenshots of each corresponding state, real pointer/keyboard/touch results, and known deviations are required before owner acceptance. Existing Figma prototype links simulate navigation and are not a complete behavior specification; use GitHub requirements for functionality. No requirement to pixel-copy synthetic content, substitute fonts or mock viewport gaps at the expense of responsive behavior, accessibility or real Migaku compatibility.

## Instant reader chrome follow-up
The owner requested instant reader-control, focus-mode and quick-settings toggles. Chrome visibility changes now preserve the exact scroll offset and reading-column geometry without anchor measurements or explicit scroll restoration. The panel is mounted once and hidden while closed. On desktop it overlays the right edge if there is insufficient space, rather than narrowing the parsed text column; the fixed toolbar still makes room for the panel. On narrow screens it remains a full-width settings overlay. A stable bottom scroll reserve keeps the last entry accessible. Reader appearance changes and genuine viewport resizing still preserve the entry anchor; batch and mode navigation still load a new document. No artificial transition on reader buttons. This deliberate layout tradeoff prioritizes latency and Migaku compatibility; review live on large annotated batches.
