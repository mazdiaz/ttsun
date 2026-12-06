# Phase 13.8a shared foundations

The baseline is `2a232f8`, the main branch merge of design documentation PR #30. Application files at that commit match `e956dca`. The baseline static build is `1796538314260`. The tested 13.8a build is `1796538717733`.

This stage shares the existing 44px toolbar target, 36px compact size, control/notice/panel radii and keyboard focus geometry. Reader and Study toolbar actions now use the shared 6px control radius. Enabled controls keep their selected fill under hover and pointer press. The other interaction states continue to use the existing semantic colors. Accent and on-accent contrast is 5.93:1 in light, 7.91:1 in dark and 6.22:1 in sepia, including the theme tile checkmark.

## Verification

| Command | Baseline | 13.8a |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | Passed | Passed |
| `pnpm check` | 0 errors, 0 warnings | 0 errors, 0 warnings |
| `pnpm build` | Passed | Passed |
| `pnpm test` | 92 passed | 93 passed |
| `pnpm test:cloudflare` | 4 passed | 4 passed |
| `pnpm exec wrangler deploy --dry-run` | Passed | Passed |

Node 24.16.0, pnpm 11.25.0, Chromium 149.0.7827.55 and Wrangler 4.171.0 were used locally. The new regression reproduced the incorrect hover color before the CSS change and passed afterward. The application suite includes the existing six viewport widths, theme switching, storage and backup v1, native reader node identity with simulated extension mutations, vertical navigation, search and bookmarks. Build output includes informational plugin timings and Playwright subprocess color warnings.

## Rendered review

Captures use 1440 × 900 CSS px on desktop and 390 × 844 CSS px on mobile. They contain synthetic CSV data imported through the Library. The consolidated Figma index and approved token, geometry, control and guardrail frames were inspected through the Figma connector. [Review index](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=70-688) · [Control specimens](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=70-881)

| Screen | Baseline | 13.8a | Approved reference |
| --- | --- | --- | --- |
| Library | [Desktop](baseline/library.png) · [Mobile](baseline/library-mobile.png) · [Empty](baseline/library-empty.png) | [Desktop](candidate/library.png) · [Mobile](candidate/library-mobile.png) · [Empty](candidate/library-empty.png) | [Hybrid controls](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-905) |
| Selection | [Hover](baseline/library-selection.png) | [Hover](candidate/library-selection.png) | [Selection](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-1356) |
| Jiten | [Dialog](baseline/jiten-import.png) | [Dialog](candidate/jiten-import.png) | [Dedicated page](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1156) |
| Study | [Cards](baseline/study.png) | [Cards](candidate/study.png) | [Compact cards](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=53-1172) |
| Reader | [Sentences](baseline/sentence.png) · [Vocabulary](baseline/vocabulary.png) · [Vertical](baseline/reader-vertical.png) | [Sentences](candidate/sentence.png) · [Vocabulary](candidate/vocabulary.png) · [Vertical](candidate/reader-vertical.png) | [Horizontal](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=59-688) · [Vertical](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=59-840) |
| Settings | [Light](baseline/settings.png) · [Dark](baseline/settings-dark.png) · [Sepia](baseline/settings-sepia.png) | [Light](candidate/settings.png) · [Dark](candidate/settings-dark.png) · [Sepia](candidate/settings-sepia.png) | [Appearance](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=66-691) |

The six desktop comparisons show the existing split import actions and grouping checkbox, Jiten dialog, current Study card density, heavier Reader chrome and larger Settings preview. The corresponding screen refinements are scheduled for 13.8b–f. Keep the visible offset focus outline from the accessibility guardrail, native system and Japanese fonts, amber target highlights and paint-only gutters. Current Reader and Study behavior opens the controls expanded. Resolve the mismatch with the handoff’s hidden-by-default direction in 13.8e, alongside the existing reader-open and navigation tests.

## Build size and reader timing

Uncompressed static output grew from 411,634 to 411,715 bytes (+81 B), including +28 B of JavaScript and +25 B of CSS. Chromium loaded a full 5,000-entry batch in each measured mode. On each of two passes per build, the capture discarded two warm-ups and retained ten full-document loads. It measured from navigation start to the existing reader-ready marker after IndexedDB load, native paragraph mount and anchor restoration. The second pass reversed build order. Times are medians with observed ranges in parentheses.

| Mode | Baseline pass 1 | 13.8a pass 1 | Baseline pass 2 | 13.8a pass 2 |
| --- | ---: | ---: | ---: | ---: |
| Sentences | 172.0 ms (160.1–191.0) | 172.6 ms (160.4–203.5) | 186.9 ms (176.8–200.0) | 186.0 ms (177.8–191.7) |
| Vocabulary | 156.9 ms (140.6–175.2) | 168.1 ms (153.4–201.6) | 156.5 ms (149.2–166.2) | 163.0 ms (143.6–179.7) |

Sentence medians differed by under 1 ms in both passes. Vocabulary medians rose by 11.2 ms and 6.5 ms with overlapping ranges. Median IndexedDB time rose by 3.9 ms and 5.1 ms while native mount time stayed within 1.2 ms. The measurements do not establish the cause of the end-to-end difference. Use the same fixture for later checks. [Baseline pass 1](baseline/metrics-first.json) · [13.8a pass 1](candidate/metrics-first.json) · [Baseline pass 2](baseline/metrics.json) · [13.8a pass 2](candidate/metrics.json)

To repeat the capture, serve each static build with `pnpm preview` on a separate local port. From the 13.8a checkout, run the capture once against each preview. The final argument points to the exact directory served by that preview.

```sh
node docs/phase-13-review/capture.mjs baseline http://127.0.0.1:4184 /path/to/baseline/build
node docs/phase-13-review/capture.mjs candidate http://127.0.0.1:4185 build
```

## Remaining verification

Live Migaku Full Power in Brave and Chrome, live Jiten access and end-to-end visual acceptance remain pending. The current evidence is from local, extension-free Chromium and Wrangler. The hosted preview and production received no deployment in this stage.
