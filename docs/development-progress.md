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
| Real Migaku Full Power in Brave | On 2026-12-04 the project owner confirmed that dictionary popups and the card editor worked in both modes, highlights and statistics followed batch and mode changes, and highlights remained usable through appearance changes while saved positions recovered after refresh and mode switches. This confirms the checked Brave workflow. Card saving and Google Chrome remain unverified. |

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

The project owner confirmed the Brave workflow in both modes and approved proceeding to the local Jiten CSV importer.

## Phase 6.3 · Jiten CSV import

The library accepts one CSV at a time through the file picker or drag and drop. A dedicated worker hashes the original bytes, decodes UTF-8, validates the CSV structure and processes it with Papa Parse. It accepts BOM, quoted commas, escaped quotes, multiline fields and mixed record endings. It preserves the original header order and parsed source fields, including unknown columns. Vocabulary retains duplicates in source order. Sentences retain their first cleaned occurrence in source order. Paired Jiten markers are removed from the displayed sentences and unmatched markers are retained with an import notice.

The importer checks for identical bytes before parsing and rechecks inside the IndexedDB write transaction. Users can open the existing collection, create an independent copy or cancel. The `ttsun` database commits collection metadata, source rows, derived entries and initial positions together. The library loads metadata only. Saved collections use full-document reader navigation with 200 sentences or 500 words per batch, separate positions per mode and last-mode recovery. The `ttsun-prototype` database remains separate for the synthetic controls.

### Verification

- `pnpm install --frozen-lockfile` succeeded. `pnpm check` found zero errors and zero warnings.
- The static production build succeeded through `pnpm test`. All 22 Chromium tests passed, including malformed CSV and UTF-8 validation, mixed line endings, native IndexedDB rollback, concurrent duplicates, cancellation, drag and drop, bounded batches, source fidelity and resume. The import test observed no off-origin requests.
- One production-preview smoke run imported a generated 772,520-byte CSV with 3,062 source rows. It saved the expected 3,062 vocabulary entries and 1,692 unique sentences, and rendered the first batch of 200 sentences. File selection to visible collection took about 925 ms on this run.
- The project owner reported a successful live CSV import on 2026-12-04.

### Limits and next step

- Phase 6.3 uses provisional limits of 10 MiB, 50,000 records plus the header, and 500,000 fields per file. The importer can be cancelled while checking or parsing. It completes or rolls back once saving begins.
- Automated tests used synthetic data. The private Shuukura reference counts and Migaku behavior on imported collections have yet to be confirmed.
- Phase 6.3 establishes the collection, source row, derived-entry and position stores.

## Phase 6.4 · Storage engine

Version 2 of the `ttsun` IndexedDB database adds a local `covers` store through an additive upgrade. Existing version 1 collections, source rows, batches and positions stay in place. An upgrade blocked by another tab shows instructions to close the older tab. A newer database version is left intact and the user is directed to that app version.

**Manage** on each library row exposes metadata-only renaming, local cover replacement and removal, and confirmed collection deletion. PNG, JPEG and WebP covers up to 10 MiB are decoded locally and resized to fit within 320 × 480 pixels without upscaling. The cover and its metadata are committed together. Deletion uses one transaction for the collection, original rows, both derived modes, positions and cover. The library refreshes changes from other tabs and loads a cover image only when its management panel is open.

A successful rename updates the library title immediately, and a successful custom cover upload displays the saved image in the open management panel. These updates use the committed values so they still appear if a follow-up storage read fails. The management panel shows a save confirmation.

Reading progress uses the timestamp of the captured reading activity. A delayed write from an older tab cannot replace a newer position for that mode. The most recent activity or deliberate mode selection determines the last mode. Opening a saved batch records a separate last-opened timestamp and leaves its stored position timestamp alone. Storage checks confirm that the collection still exists before writing progress. The library shows estimated browser storage usage and offers an optional persistence request.

### Verification

- `pnpm check` completed with zero errors and zero warnings. The static build and all 32 Chromium tests passed through `pnpm test`, including immediate title and cover updates after a simulated storage read failure.
- Tests exercise a populated version 1 upgrade, blocked and newer-version handling, cross-tab renaming and deletion, deletion rollback, cover resize/replacement/removal and quota rollback, persistence denial, protection against stale and passive reading-position writes, and retention of a pending import when another tab deletes its duplicate.

### Limits and next step

- Phase 6.4 used a compact list until the bookshelf arrived in Phase 6.5.
- Collections remain local to the current browser profile and origin. Backup/restore remains a follow-up. The version upgrade was verified in Chromium with a synthetic legacy database.
- The cover file size limit applies to the encoded image. The browser decodes the source before downscaling it.

## Phase 6.5 · Bookshelf

The library defaults to a responsive cover grid and offers a compact list. Generated covers use the collection title and a stable color palette. A local custom cover appears directly on the shelf after upload. Removing it restores the generated cover. Thumbnails keep a 2:3 ratio and crop custom images for display. Custom images load as books enter the viewport.

Search matches the title or source filename. Sort by import date, last opened, title, word count or sentence count. The chosen sort and view persist in local browser preferences. Cards show collection counts and the saved position in the last reading mode. Selecting a book resumes the existing reader session. The library reads collection metadata and saved positions without scanning source rows or reader batches.

The **Import CSV** button and library drop area keep imports on the bookshelf. A successful import clears the search filter so the new book can appear. The **Manage** menu opens a keyboard-accessible dialog for rename, cover changes, and confirmed deletion. Browser storage information and the synthetic compatibility fixtures remain available below the library.

### Verification

- `pnpm check` reported zero errors and warnings. The static build and all 37 Chromium tests passed through `pnpm test`.
- Tests cover generated and custom covers, offscreen cover loading, keyboard focus during deletion confirmation, search and saved sort/view preferences, mobile overflow, and reading position recovery. Desktop light and phone-width dark layouts were inspected in a disposable Brave session with synthetic collections.

Phase 6.6 is the mining reader interface.

## Phase 6.6 · Mining reader

The reader controls remain hidden on entry. The side panel identifies the collection and shows its current mode, page and entry position. Previous, next, page jump and mode changes open a new document. Focus mode hides the header chrome while keeping a visible exit button. Escape closes the controls when focus is inside the panel. Document-wide navigation shortcuts remain deferred until they can be checked with Migaku.

Imported collections support independent sentence and vocabulary batch sizes from 10 to 1,000, with 200 and 500 as their defaults. An optional All entries setting warns about parsing load and takes effect only after Apply. Changing the active batch size saves the current entry, then reloads at the page containing that entry. The compatibility fixtures retain two fixed 24-entry batches per mode.

## Phase 6.7 · Settings

The library’s Settings page and the reader’s quick panel share theme, Gothic/Mincho, font size and weight, line height, entry spacing, and reader width. Theme and typography changes update CSS around the existing paragraphs. The full Settings page also has a live sample, library sort/view defaults, a reset, and browser storage information. Resetting preferences does not reset reading progress or collections. Existing prototype theme and font size are read as a fallback until saved in the current preferences.

## Phase 6.8 · Integration and verification

- The frozen dependency install completed, Svelte and TypeScript reported zero errors and warnings, and the static build passed. All 44 Playwright Chromium tests passed.
- Tests cover document-based navigation, per-mode batch sizes, display-all confirmation, save failure and retry, restoration from a persisted history event, extension-like node identity, zero-spacing anchors, and preference migration/reset.
- Separate clean-profile Brave and Firefox smoke tests at 390 CSS pixels imported a 71-row synthetic collection, opened a 25-entry first batch, jumped to a 21-entry final batch, changed typography and restored page 3 after refresh. Both browsers reported no horizontal overflow. Migaku was disabled in these integration runs.

### Phase 7 · Live Migaku check

On 2026-12-05 the project owner confirmed the updated reader check in Brave with Migaku Full Power. The check covered page jumps, font changes and batch-size changes in both modes on an imported collection, including current-batch highlights and statistics and retention of the current entry after changing batch size.

The earlier Brave prototype check also covered dictionary popups and the card editor. Migaku in Chrome, saving a real card, larger display-all batches with Migaku enabled, and production hosting remain unverified.

### Phase 8 · Static release preparation

On 2026-12-05, the frozen dependency install, Svelte and TypeScript diagnostics, and production build passed. All 44 Playwright Chromium tests passed. The GitHub Actions configuration passed `actionlint` locally. It runs the checks and keeps the resulting `build/` as a downloadable artifact. Its first GitHub-hosted run subsequently passed ([Static build checks](https://github.com/mazdiaz/ttsun/actions/runs/47455494449)).

A local ZIP held 34 build files with all seven prerendered HTML routes at their expected paths. Python's plain HTTP server served the extracted ZIP. All seven paths returned HTTP 200, and the `/reader` redirect preserved the query string. Chrome 158.0.8127.108 and Brave 158.1.100.62 each imported a synthetic collection and recovered its final batch, saved position, and theme after restarting a clean browser profile. Migaku was disabled during these static-host checks.

A separate Chrome smoke test on the local production preview rendered all 5,000 generated entries in each reader mode. The app reported reader-ready times of 139 ms for sentences and 138 ms for vocabulary on that run with Migaku disabled.

### Phase 8 · Cloudflare deployment candidate

On 2026-12-05, the project implemented D17–D20. Wrangler 4.171.0 targets `build/` with assets-only hosting and `workers.dev` enabled. The local runtime verified directory slashes, reader query preservation, direct links, asset MIME types, a true 404, and conditional HTML revalidation. Fingerprinted JavaScript and CSS received one-year immutable headers. The [license review](license-review.md) cleared MIT for the original code and recorded the upstream notices shipped with the candidate.

- `pnpm install --frozen-lockfile`, `pnpm check` and the static build passed. Svelte and TypeScript reported zero errors and zero warnings. All 44 existing Playwright tests and all four Wrangler-local deployment tests passed. `wrangler deploy --dry-run` completed. GitHub Actions runs both suites and the dry run before uploading the static artifact. [Static build checks](https://github.com/mazdiaz/ttsun/actions/workflows/static-checks.yml)
- Chrome 158.0.8127.108 and Brave 158.1.100.62 retained a synthetic collection, dark theme, sentence batch size and the saved sentence position across two builds at the same local Wrangler HTTPS origin. These clean-profile tests used the local certificate and ran with Migaku disabled.

## Phase 8.4 · Staging completion report

### Cloudflare staging

On 2026-12-05, the owner authorized Wrangler and the free Cloudflare account subdomain `mazdiaz.workers.dev` was registered. Staging deployment `463af2e7-7163-4e03-a587-c9714296f153` serves build `1796432977761` from application commit `01a12d6`. The assigned production hostname is `ttsun.mazdiaz.workers.dev`. Cloudflare confirmed that the production route is disabled and has zero deployments. The separate staging route used during hostname setup is disabled. [Stable HTTPS acceptance preview](https://phase8-acceptance-ttsun.mazdiaz.workers.dev/)

### License review

The review cleared MIT for Ttsun’s original code, with `mazdiaz` as the copyright holder. The review checked the locked dependencies, tracked source and assets, and browser output. `NOTICES.txt` ships the original license and upstream notices for the packaged code. [Review details](license-review.md) · [MIT license](../LICENSE) · [Notices](../static/NOTICES.txt)

### Automated verification

- The frozen install, Svelte and TypeScript check, and static build passed. All 44 application tests and four Wrangler-local tests passed, and the Wrangler deployment dry run succeeded.
- Hosted HTTPS checks verified all seven routes, reader redirects that preserve query strings, 404s, JavaScript and CSS loading, and the license notices. HTML revalidates, fingerprinted files use one-year immutable caching, and the preview sends `noindex`. The hosted HTML omitted `ETag`, so the conditional HTML `304` check was verified locally in Wrangler.
- Chrome and Brave imported a synthetic collection, opened a direct reader URL, and saved separate sentence and vocabulary positions on build `1796432129072`. After the update to `1796432977761` on the same origin, both browsers recovered the collection, preferences, both positions and the direct reader link. These tests ran with Migaku disabled.

### Manual acceptance and release blockers

- The owner reported that the guided Brave test passed with Migaku Full Power in both reading modes. It covered highlights, known-word statistics, dictionary popups, navigation, typography, batch-size changes, and reading position recovery.
- With the owner’s approval, save a disposable card from synthetic text and confirm it reaches the selected destination. Live Migaku in Chrome remains to be checked where available.
- Production requires explicit owner approval after acceptance. Use the [manual acceptance checklist](deployment.md#manual-acceptance-on-https) to record the remaining results.

## Phase 9 · Quiet Editorial UI/UX refinement

On 2026-12-05, the owner approved D21–D27 and the consolidated [design system](09-design-system.md). The implementation is in `af4736f` (shared tokens, branding and bookshelf) and `15518ff` (reader, settings, and regression coverage). The application continues to serve seven static routes and uses the existing IndexedDB stores and local preference keys.

- The frozen install and Svelte check passed with zero errors or warnings. All 55 application tests and four Wrangler-local tests passed. Wrangler 4.171.0 also completed a deployment dry run. The exact checked static artifact is build `1796437501049`.
- Chromium fit checks covered 320, 390, 768, 1024, 1440 and 1920 CSS px. Native browser zoom at 200% passed at a 632 CSS px layout width. A same-origin swap from `a04260b` to the candidate retained the collection, cover, theme, typography, library view, last mode, batch sizes and both positions.
- The raw static output grew by 17,650 bytes. Across ten local 5,000-entry runs per mode, median reader-ready time changed from 109.4 to 107.6 ms for sentences and 75.8 to 77.5 ms for vocabulary. [Screenshots, measurements and verification details](phase-9-review/README.md)
- The hosted Phase 8 preview continues to serve build `1796432977761`, deployment `463af2e7-7163-4e03-a587-c9714296f153`. After separate approval to update it, verify Phase 9 with Migaku Full Power in Brave and Chrome, including popup placement near the toolbar and panel, word overlays, statistics and retention. A disposable card save and production promotion require owner approval. [Hosted acceptance checklist](deployment.md#manual-acceptance-on-https)

### Phase 9 visual review

Initial redesign branch codex/phase-9-quiet-editorial was reviewed; visual fidelity and controls need corrections, and merge was not recommended. D28 establishes Figma as the visual reference after owner acceptance. D29 approves the floating-corner reader layout in response to the owner's observed Migaku top-bar conflict. Revised Figma frames are linked in [visual correction reference](09-figma-review.md). No app code, live extension regression testing, merge or hosted deployment in this planning step. Full visual acceptance remains open.

### D30 · Figma-based correction pass authorized

Owner accepted Figma Revision 4 on 2026-12-05. Continue existing Phase 9 branch using the [Figma visual reference](09-figma-review.md). Initial branch head at handoff: ad5006b; no open PR visible via GitHub connector. No app code changed during this approval. Implementation, actual browser visual/functional review, Migaku regression, merge and hosted deployment remain separate outstanding gates.

### Phase 9 correction candidate

ChatGPT applied an initial Figma-based correction on the existing branch, commits `67b0d44` and `50405b0`. [Correction notes](phase-9-correction-review.md). The original test results above apply to the previous candidate, not these changes. Draft PR #1 is for verification only. New CI, visual and real Migaku acceptance are pending; no merge to main or deployment authorized.

## Phase 13.8a · Baseline and shared foundations

- Verified main at `2a232f8` after design documentation PR #30. Its application matches `e956dca`. The baseline passed 92 application tests and four Wrangler-local tests.
- Shared control size, radius and focus styles and fixed selected styling during hover and press. The 13.8a build `1796538717733` passed the frozen install, static build, Svelte check with zero diagnostics, 93 application tests, four Wrangler-local tests and a Wrangler dry run.
- Baseline and candidate captures use synthetic imports. The review records the Figma comparisons, local reader-ready timings and remaining visual differences. Real Migaku and live Jiten testing are pending. Phase 13.8b and hosted deployment are outside this candidate. [Phase 13.8a review](phase-13-review/README.md)

## Phase 13.8b · Library and series

- Implemented Library Option C from the approved Figma frames. The unified Import menu opens the existing Jiten dialog or CSV picker. A series keeps its representative cover, full title and source labels, with a separate volume search and responsive grid and list views.
- Selection spans searches and series. A mixed checkbox shows partial series selection, and deletion confirms the exact chosen titles through the existing atomic transaction.
- Build `1796540278866` passed the frozen install, Svelte check with zero diagnostics, static build, 95 application tests, four Wrangler-local tests and the Wrangler dry run. A 200% Chromium zoom check and synthetic same-origin update check passed. [Phase 13.8b review and screenshots](phase-13-review/library.md)
- Live Migaku, live Jiten and hosted acceptance remain pending. The next stage is the dedicated Jiten import page. No hosted deployment was run.

## Phase 13.8c · Dedicated Jiten import

- Implemented approved Option B at `/import/jiten/`. The route separates catalogue search, scope and options, download progress, and local save results. Manual CSV and Jiten use the same fingerprint, worker and atomic save pipeline. Jiten request restrictions and storage schema are retained.
- Cancellation and a storage connection change wait for any active save to settle before stopping the rest of the batch. Duplicate decisions and partial failures report per-file outcomes.
- Build `1796542072999` passed the frozen install, Svelte check with zero diagnostics, production build, 103 application tests, four Wrangler-local tests and Wrangler dry run. Chromium zoom at 200% and a synthetic same-origin duplicate check passed. [Phase 13.8c review and screenshots](phase-13-review/jiten.md)
- Live Migaku, live Jiten and hosted acceptance remain pending. Phase 13.8d is Compact Study. No hosted deployment was run.

## Phase 13.8d · Compact Study candidate

- Candidate based on main `12dc9ae`, after completed 13.8a–c. Reviewed approved Figma compact desktop, settings, filtered and narrow frames. Reuses current Icon and dynamic PitchGraph, native ruby and CSS highlights.
- Refines flexible card hierarchy, occurrence/frequency distinction, field visibility panel, active filter summary, individual clear actions, combined reset to saved unfiltered position, and empty state. Retains existing data, preferences, filters, bookmark semantics and pagination. Adds focused regression coverage for filter reset and responsive fit.
- Local build/browser verification is unavailable in this chat environment (GitHub DNS/network and pinned dependencies unavailable). CI and rendered comparison pending; no claim of passing tests or live Migaku compatibility. No deployment. Stage 13.8e–g remain pending.

## Phase 13.8e–g · Reader, settings and integration candidate

- Study PR #34 (`4a2307e`) passed GitHub Actions run 47624980121 and was merged; current baseline is `b98d8b4`.
- Reader: shared generated mode-label, pager and position styling across native reader and Study; vertical next/previous ordering and refresh placement; quick settings typography and mining feedback. Preserve current actual startup chrome (existing tests require expanded), original scroll/anchor mechanics and mineable DOM. Mobile quick settings retain the existing full-height overlay to preserve access and extension clearance.
- Global settings: responsive category selector, storage usage and unavailable states, themed backup controls, native modal restore confirmation with opt-in preferences and existing merge semantics. Added narrow settings and storage API coverage. No new storage schema, dependencies or remote services.
- Integration candidate: existing full CI and new tests required; owner visual review, real Migaku/Jiten, same-origin upgrade, zoom, accessibility and performance verification remain pending. Local clone/install unavailable in chat (DNS and pnpm unavailable); no claim of rendered fidelity. No hosted deployment.

## Migaku integration follow-up

- Page and position counters use attribute-backed generated text with accessible labels, matching existing reader mode tabs and entry gutters. This avoids stale detached text nodes if a parser rewrites chrome. Native Japanese content and paging/position logic are unchanged.
- Library ↔ Settings and Library → Jiten use client-side navigation; reader/Study exit to library and Study appearance settings avoid full reload. Opening reading documents, cross-mode reading, explicit refresh and required batch reloads retain existing behavior. Added regression coverage; actual Migaku behavior requires live owner testing.

## Phase 14.1–14.2

- Zero Trust activated, team domain ttsun-private.cloudflareaccess.com, owner-only Worker Access policy covers both existing Ttsun Workers including previews. Owner confirmed login via browser; production remains disabled. No library migration.
- Private Jiten handler candidate: verified Access context/audience, same-origin intent header, strict endpoint/body/query allowlist, streamed bounded responses, SQLite-backed rolling quota, no cache or credentials. Local direct imports preserved. Added Node handler tests and actual local Wrangler unauthorized-path test. CI and hosted authenticated/unauthenticated verification pending; no new deployment.

- Phase 14.2 follow-up: owner updated the private preview but Jiten imports still failed. Cloudflare documents that Static Assets omit ctx.access; use signed Cf-Access-Jwt-Assertion verification against the configured team JWKS instead. Added real RSA-signature tests covering forged, expired, wrong issuer/audience and unavailable keys. No relaxation of Access or quota; corrected build must pass CI and be redeployed to existing private preview for live confirmation.

- Preview deployment 9 confirmed correct pinned issuer, audience and SQLite quota namespace; owner still sees local authentication rejection. Exact failure was previously collapsed to a generic message, not established. Candidate adds fixed non-sensitive verification diagnostics and signed CF_Authorization cookie fallback when the assertion header is absent, retaining full issuer/audience/signature/lifetime checks. Existing Access policy unchanged. No hosted deployment by this session.

- Live owner-run diagnostic confirmed the exact failure: manual redirect mode fetched the pinned team JWKS with HTTP 200 and two keys (5,116 bytes; about 420 ms), while redirect:'error' threw TypeError before network I/O because fetch_redirect_error is not enabled. Switched the signing-key request to manual mode with fail-closed rejection/cancellation of non-2xx responses, preserving all token verification and fixed issuer/audience checks. Added regression coverage for unsupported strict redirect mode and HTTP 301/302/303/307/308 responses. No production or acceptance preview deployment by this session; CI and authenticated import verification remain required.

- Owner verified hosted Jiten title search and displayed covers after PR #41. CSV import still returns generic 502. Root cause of download failure not yet established; the handler deliberately maps several failure conditions to 502. Added bounded, fixed diagnostic codes and numeric upstream status to distinguish connection/timeout, HTTP error, rejected redirect, format, empty body and oversized response. No raw upstream error body, credentials or URLs exposed. Existing authentication, rate limits, redirect rejection and response bounds retained. Live import remains pending; no deployment by this session.

- Hosted anonymous CSV export returned Jiten HTTP 418. Owner contacted Jiten developer and requested a test of documented API-key authentication. Candidate supports optional encrypted preview secret for the fixed authenticated CSV path only. Added tests for key isolation, unauthorized/invalid requests, keyless behavior, redirects and rejected downloads. CI, secret setup and live single-volume test pending; no deployment or actual key handled by chat.

- Local Jiten import UI follow-up: owner confirmed both Unnamed Memory volumes saved successfully despite stale downloading heading and row labels. Completion count and footer transitioned correctly. Key changing status elements to remount rather than update potentially detached text nodes. Added two-volume regression simulating text-node replacement during download and verifying saved collections. No changes to download, persistence, authentication or quota logic. CI and live Migaku confirmation pending.

- Phase 14.4b candidate: separate synthetic-only sync handler, fixed bounded SQLite receipts, revision CAS/idempotency, exact-origin popup bridge with explicit user approval, existing Access verification. No changes to current Worker configuration, library or Jiten. Unit tests and isolated Wrangler dry-run added to CI. Live protected preview provisioning and browser/mobile test remain pending; no cloud resources or billing changed. See docs/14-sync-prototype.md.

- Phase 14.4b live: owner reported successful synthetic transfers at cloud revisions 2 and 3 after PR49 landing-query fix; explicit second-device revision confirmation not recorded. 14.4c.1 implements isolated immutable collection format, exact-ID export, validated restore with conflict guard, bounded resumable chunk storage and Access-gated handler. No Worker routing/bindings or real data deployment. UI/bridge integration and acceptance pending. See docs/14-sync-collection-transfer.md.

- Phase 14.4c live acceptance (2026-12-07): PR #56 merged at `018883373aa991a1b26547cc39b19f0dbc54c558` after successful Static build checks. Owner confirmed disposable PC-to-phone transfer with three vocabulary entries and three sentences; session handoff records namespace continuity on deployment 19. Initial small-fixture gate passed. Full backup, representative large and multi-volume transfers, duplicate/retry checks, actual Migaku regression and Figma sync refinements remain pending. See [collection transfer acceptance plan](14-sync-collection-transfer.md). No application code or cloud configuration changes in this documentation update.
