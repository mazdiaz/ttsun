# Development progress

## Phase 6.1 · Initialization

Commit `893596c` initialized the SvelteKit application on top of planning commit `456ac28`. The application uses Svelte 5, TypeScript, Vite, pnpm and the static adapter. The development server returned HTTP 200, and the first Chromium production smoke test passed.

## Phase 6.2 · Compatibility prototype

The prototype is the commit titled `feat: build Migaku compatibility prototype`. The home page links to four prerendered Japanese controls and an async IndexedDB reader with the same ordered fixtures. The reader presents all 24 selectable paragraphs for the current batch, with two batches each for sentences and vocabulary. Page and mode links start new documents. The reader saves entry indices per mode, restores them after refresh, and applies theme and font size with CSS. Use **Show reader controls** to reveal the panel.

### Local commands

Use Node.js 24 LTS and pnpm 11.25.0. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm exec playwright install chromium
pnpm test
pnpm build
pnpm preview --host 127.0.0.1 --port 4173 --strictPort
```

The manual test origin is [http://127.0.0.1:4173/](http://127.0.0.1:4173/). For development use `pnpm dev --host 127.0.0.1 --port 5173 --strictPort`. Keep the same origin and Chrome profile across manual runs so the browser can recover the same saved positions.

### Automated and manual status

| Check | Status |
|---|---|
| Svelte and TypeScript | `pnpm check` passed with zero errors and zero warnings |
| Static production build | `pnpm build` passed and emitted the home, reader shell, and four controls in `build/` |
| Chromium | `pnpm test` passed all 14 tests, including alignment with simulated inline translations in both modes, the sentence fixture upgrade with position recovery, and safe literal rendering in a test-only record. |
| Real Migaku in Brave | On 2026-12-04 the user reported correct parsing, highlights, and known-word statistics across the static controls and both IndexedDB reader modes. The static vocabulary page exposed an alignment issue after inline translations loaded. After a CSS correction, a live recheck with Migaku Early Access in Brave showed aligned text and active highlights on vocabulary page 2 in both the static control and the IndexedDB reader. |
| Real Migaku Full Power gate | Dictionary and card-editor behavior, repeated navigation and refresh, parsed DOM preservation, and reading-position recovery with the real extension still need explicit results. Google Chrome has yet to be tested. |

### Prototype choices and known limits

- The fixed 24-entry batches make first and last entries easy to verify. Production batch sizes, configurable sizes and performance at scale remain unverified.
- The isolated `ttsun-prototype` IndexedDB database uses only `entries` and `positions`. A fresh database seeds the current text atomically. Version 2 replaces the sentence containing angle brackets at its existing index and preserves stored positions. The markup-like sample lives only in the tests.
- The reader uses native IndexedDB tests through Playwright. Unit-test tooling and CI can be added when the importer or another feature needs them.
- Extra space at the end of the reader lets the final entry align with the reading position after shrinking the type or enlarging the window. The reader tracks an entry index. A sudden tab or browser closure can lose the last unsaved scroll update.
- The prototype compares static HTML with full-document IndexedDB navigation. Client-side navigation, HTTPS hosting, and compatibility beyond the reported Brave checks remain unverified. Timing measures cover the app only.
- The reader CSS aligns the Japanese text within Migaku’s inline translation markup in both modes while preserving annotation space. Vocabulary alignment was verified live in Brave. The live sentence recheck was blocked when browser automation could not identify the active URL. Recheck the alignment when upgrading the extension.
- Hosting provider, production domain and license still need a decision.

## Manual Migaku Full Power test

1. Open the production preview in desktop Chrome with Migaku installed and signed in. In the extension menu, allow site access for `127.0.0.1`, select Japanese, choose **Full Power**, and enable **Word Overlays** if they are hidden. Record the Chrome and Migaku versions, channel, origin, and commit (`git rev-parse --short HEAD`). [Migaku Full Power and overlays](https://migaku.com/blog/changelog) · [Migaku site permissions and dictionary](https://migaku.com/blog/youtube/the-popup-dictionary-migaku-browser-extension)
2. From the [prototype home](http://127.0.0.1:4173/), open the static control for each of the four batches. Verify known and unknown indicators, then open dictionary popups on words near the start, middle and end. Check Migaku’s detailed page statistics. Record any batch where the control itself fails. [Migaku’s text-site toolbar](https://migaku.com/blog/youtube/the-toolbar-on-text-sites-migaku-browser-extension)
3. Open the IndexedDB reader and repeat those checks for **Sentences** and **Vocabulary**, on both pages. Use **Next**, **Previous**, and the mode links in **Show reader controls**. Page 1 uses everyday terms and page 2 uses astronomy terms. Check that the statistics reflect the current content after each navigation. Compare with the matching static control, allowing for the extension’s own tokenization and your known-word history. Open the card editor from an entry in each mode and confirm the target word and available context. If you choose to save a disposable card, record that separately from editor-only success.
4. If overlays or statistics are missing or stale, wait for the complete batch, try a normal Chrome refresh, and record whether that recovers the current page. If you use a visible Migaku re-enable action, log it separately. Repeat at least 10 transitions per mode, including first opens and warm navigation. Classify each result as pass, pass with repeatable manual recovery, fail, or untested. A dictionary popup alone does not satisfy the gate.
5. Scroll to a middle entry and pause briefly to let the app save it. Open and close the reader controls, switch the theme, change the font size, and resize the window. Check that existing overlays and dictionary interactions remain usable and that the same entry stays near the top. Set distinct positions in the two modes, switch back and forth, and refresh each one to verify recovery. If inspecting the DOM, keep a DevTools reference to a parsed paragraph and its annotation before changing appearance, then confirm both nodes remain connected and retain their identity.
6. Record outcomes by control or reader, mode, page, and navigation type. Include the 24-entry batch size, Ttsun ready time shown in the panel, observed Migaku ready time, overlays, dictionary, current-page statistics, card outcome, recovery steps, and position result. If needed, search `ttsun:` in the DevTools Performance timeline or run `performance.getEntriesByType('measure').filter(({ name }) => name.startsWith('ttsun:'))` in the Console for IndexedDB, mount, and reader-ready times.

### Gate and next step

Record the actual Full Power results for both modes. Both need reliable overlays, current-page statistics, dictionary and card-editor behavior, along with preserved parsed DOM and reading positions. Consistent manual refresh is acceptable. If the static controls work and async batches still fail, compare the app timing with the observed parse timing before changing the renderer or adding features. Begin Phase 6.3 CSV import only after the gate passes and the project owner approves proceeding.
