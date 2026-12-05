# Phase 9 review

Quiet Editorial implements D21–D27 on the static Ttsun app. The bookshelf, reader and settings share the approved themes, native controls, and original book mark. The reader keeps window scrolling, stable native Japanese paragraphs and full-document navigation for mode, page, and active-batch changes. The IndexedDB schema and preference keys are carried forward.

| Reference | Commit or build |
| --- | --- |
| Pre-change checkout | `a04260b` |
| Shared tokens, branding and bookshelf | `af4736f` |
| Reader, settings and regression coverage | `15518ff` |
| Dry-run acceptance candidate | `1796437501049` |
| Previously hosted preview | Build `1796432977761`, commit `01a12d6`, deployment `463af2e7-7163-4e03-a587-c9714296f153` |

The local candidate ZIP is `dist/ttsun-phase9-15518ff.zip`. SHA-256 is `41e4e57e638b1b2cb3316b14e7d31ad5996f388895ed0aa95eb43ed3bbcaee6f`. It contains the verified static directory contents at the archive root.

## Screenshots

Desktop captures use 1440 × 900 CSS px and mobile captures use 390 × 844 CSS px. All collections and Japanese text shown are synthetic.

| Screen | Before | After |
| --- | --- | --- |
| Empty library | [Before](before-empty.png) | [After](after-empty.png) |
| Populated bookshelf | [Before](before-shelf.png) | [After](after-shelf.png) |
| Sentence reader | [Before](before-sentence.png) | [After](after-sentence.png) |
| Vocabulary reader | [Before](before-vocabulary.png) | [After](after-vocabulary.png) |
| Reader controls | [Before](before-reader-controls.png) | [After](after-reader-controls.png) |
| Global settings | [Before](before-settings.png) | [After](after-settings.png) |
| Mobile bookshelf | [Before](before-mobile.png) | [After](after-mobile.png) |

The quick settings panel is shown in [light](after-quick-settings.png), [dark](after-dark.png), [sepia](after-sepia.png) and [mobile light](after-mobile-quick-settings.png). Wide readers dock the panel from 896 CSS px. Below 896px it overlays the reading surface, and at 640px and below it spans the viewport. Footer controls are hidden while the panel overlays them. The reader body remains mounted throughout.

## Verification

| Check | Baseline | Candidate |
| --- | --- | --- |
| Frozen pnpm install | Passed | Passed |
| Svelte and TypeScript | 0 errors, 0 warnings | 0 errors, 0 warnings |
| Chromium application suite | 44 passed | 55 passed |
| Wrangler-local deployment suite | 4 passed | 4 passed |
| Wrangler deployment dry run | Phase 8 documented | Passed with Wrangler 4.171.0 |

The candidate suites checked keyboard tabs and focus return, page-jump dismissal, rapid slider updates, retry after a preference write failure, all themes including System resolving to light and dark, reduced motion, reset confirmation, and draft retention across categories. Existing coverage exercises import validation and rollback, data upgrades, collection management, independent positions, full-document navigation, and representative extension-inserted descendants. At 320, 390, 768, 1024, 1440 and 1920 CSS px, the test imported a long title and checked the bookshelf, reader with expanded navigation, page jump, quick panel, and settings for horizontal overflow. The final entry in the loaded batch stayed above the footer at each width. Actual 200% Chromium browser zoom was checked on the library, reader and settings, reducing the CSS viewport from 1264 to 632px.

A separate same-origin update test installed data using the baseline build, switched the files served to that origin and verified the collection, custom cover, sepia theme, 28px font, list view, separate batch sizes, last mode, and separate reading positions. Run it with the baseline on port 4184 and candidate on 4174 using `node docs/phase-9-review/verify-update.mjs`.

## Performance

Measurements used Windows build 26300 on a Ryzen 7 7800X3D with Node 24.16.0, pnpm 11.25.0 and Playwright Chromium 149.0.7827.55. Two local Vite production previews served the baseline and candidate. Each reader loaded all 5,000 synthetic entries in its selected mode, with Migaku disabled. After two warm-up loads per mode, ten full-document loads measured the app’s `ttsun:reader-ready` mark from navigation start through IndexedDB read, paragraph mount and anchor restoration. The table reports medians and observed ranges. Build sizes are uncompressed bytes across the static output.

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Static build | 224,481 B | 242,131 B | +17,650 B (+7.9%) |
| JavaScript | 173,614 B | 186,336 B | +12,722 B |
| CSS | 14,408 B | 19,844 B | +5,436 B |
| Sentence reader ready | 109.4 ms (104.4–144.9) | 107.6 ms (100.8–156.3) | −1.8 ms |
| Vocabulary reader ready | 75.8 ms (72.4–95.0) | 77.5 ms (75.6–80.0) | +1.7 ms |

The static build growth comes mainly from the new controls and layout styles. The two median timing changes are small relative to run-to-run variation. These local measurements do not establish hosted or extension performance. See [baseline samples](before-metrics.json), [candidate samples](after-metrics.json) and the [capture script](capture.mjs).

## Hosted acceptance

The existing HTTPS preview still serves Phase 8. The Phase 9 candidate is ready for owner review and separate approval to update that preview. The updated app’s real Migaku overlays, statistics, popup placement and parsing in Brave and Chrome, same-origin retention on hosted HTTPS, and the approved disposable-card save remain pending. Production promotion has its own approval gate. [Hosted checklist](../deployment.md#manual-acceptance-on-https)
