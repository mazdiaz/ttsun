# Phase 13.8c · Dedicated Jiten import

The Library’s Import menu opens the prerendered `/import/jiten/` route. The page follows approved Option B: find a title, choose its scope and options, then import. Returning from a title selected through search keeps the submitted query, filter and results in the current page session.

The Library picker and Jiten page share the CSV worker, exact-byte fingerprint checks and atomic IndexedDB save path. Jiten uses its existing public requests, bounded responses, allowed cover CDN and timeout. The page distinguishes completed downloads from committed collections. Cancelling downloads discards the batch before saving. Cancel remaining during a local write waits for the active transaction and stops the rest. Completed saves survive cancellation and later failures. Duplicate choices preserve the existing copy unless the user explicitly requests a separate copy.

## Rendered review

The Figma connector supplied the 15 desktop and five mobile workflow frames on the approved Jiten page. Captures use synthetic CSVs and mocked catalogue/download responses at 1440 × 900 and 390 × 844 CSS pixels. The [pre-redesign modal](baseline/jiten-import.png) is available for comparison.

| State | Rendered capture | Approved frame |
| --- | --- | --- |
| Find a title | [Initial](jiten/initial.png) · [Results](jiten/search-results.png) · [Mobile](jiten/mobile-search.png) | [Initial](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1112) · [Results](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1156) · [Mobile](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-2182) |
| URL, loading and empty | [Paste URL](jiten/paste-url.png) · [Loading](jiten/search-loading.png) · [No matches](jiten/no-matches.png) | [URL](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1259) · [Loading](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1344) · [No matches](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1297) |
| Choose | [Whole title](jiten/choose-whole.png) · [Multiple volumes](jiten/choose-parts.png) · [Mobile](jiten/mobile-choose-parts.png) | [Whole](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1586) · [Parts](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1392) · [Mobile](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-2278) |
| Import | [Downloading](jiten/downloading.png) · [Saving](jiten/saving.png) · [Duplicate](jiten/duplicate.png) | [Downloading](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1853) · [Saving](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1901) · [Duplicate](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-1949) |
| Outcome and recovery | [Complete](jiten/complete.png) · [Partial failure](jiten/partial.png) · [Connection error](jiten/connection-error.png) · [Mobile complete](jiten/mobile-complete.png) | [Complete](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-2004) · [Partial](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-2052) · [Connection](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-2098) · [Mobile](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=46-2449) |

The page uses the app’s native controls, focus rings, fallback book mark and font stacks. It keeps results and part choices scrollable on mobile. The mobile footer follows the content to leave room for the options and actions. The active import blocks navigation until the user cancels or the batch settles. Progress bars count finished work, and the catalogue request indicator is indeterminate. The manual fallback opens a local file picker on the import page and uses the shared CSV pipeline.

Run `pnpm build`, start `pnpm preview --host 127.0.0.1 --port 4174`, then regenerate the captures.

```sh
node docs/phase-13-review/capture-jiten.mjs http://127.0.0.1:4174
```

## Verification

- Frozen install, Svelte and TypeScript checks with zero diagnostics, the production build, **103 application tests**, **4 Wrangler-local tests**, and the Wrangler 4.171.0 dry run passed.
- Targeted browser coverage includes direct navigation, paged and empty searches, the 10-part limit, URL validation, timeout and blocked-network recovery, manual fallback, duplicate decisions, cancellation before and during writes, a partial local failure, and the prerendered route and slash redirect. The storage connection regression checks both the reported status and the actual committed collection.
- Actual Chromium zoom at **200%** (712 × 402 CSS pixels) kept search, URL, part selection, options, and the import action reachable without horizontal overflow. The 320px browser case covers the mobile selection limit and download cancellation.
- A synthetic same-origin update from the pre-Phase 13 app matched the existing fingerprint on the new route. Skipping the duplicate retained one collection, its bookmark, and its saved reader position.

Local checked build `1796542072999` has 451,943 bytes of uncompressed static output, up 27,386 bytes from 13.8b. Reader timing was outside this stage’s verification. The screenshots and browser tests use mocked Jiten responses. Live Jiten, Migaku, and hosted acceptance remain pending. No hosted deployment was run.
