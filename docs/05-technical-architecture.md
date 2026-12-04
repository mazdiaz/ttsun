# Technical architecture — Phase 5

## 5.1 Technology stack — confirmed foundation

D16: user approved SvelteKit as the framework following the proposed Svelte 5 + SvelteKit + TypeScript + Vite foundation, with local-first IndexedDB and static hosting as the architectural direction. Build independently, using Ttsu as a reference rather than forking the entire application.

| Layer | Technology | Status |
|---|---|---|
| UI | Svelte 5 | Agreed foundation |
| Framework | SvelteKit | Confirmed |
| Language | TypeScript | Agreed foundation |
| Build | Vite | Agreed foundation |
| Storage | IndexedDB | Local-first direction |
| Styling | Native CSS and custom properties | Proposed |
| Database wrapper | idb | Proposed |
| Small preferences | localStorage | Proposed |
| CSV | Papa Parse | Proposed |
| Import processing | Web Workers | Proposed |
| Package manager | pnpm | Proposed |
| Tests | Vitest and Playwright | Proposed |
| CI | GitHub Actions | Proposed |
| Deployment | SvelteKit static adapter; hosting provider TBD | Proposed |

Reference: Ttsu's [package manifest](https://github.com/ttu-ttu/ebook-reader/blob/main/apps/web/package.json) and [Svelte configuration](https://github.com/ttu-ttu/ebook-reader/blob/main/apps/web/svelte.config.js). Ttsu uses Svelte 4, SvelteKit, Vite, TypeScript and a static adapter; Ttsun will start with Svelte 5. Do not copy code or assets without reviewing license obligations. Exact compatible dependency versions and software license remain undecided.

## Architecture constraints

Browser-based local-first application, static hosting preferred, no required account, server-side vocabulary database or dataset upload. Native HTML reader with stable page URLs and full-document navigation for changed batches, subject to compatibility tests. Keep reactive reader chrome separate from stable mineable Japanese DOM; appearance changes should use CSS rather than replace parsed text.

Critical first prototype: local collection loading occurs asynchronously. Test when Migaku detects text, whether manual parsing/refresh works, and whether the extension's DOM modifications survive UI changes before committing to a routing/rendering implementation. Full document navigation alone cannot guarantee recognition.

Keep application code and user datasets separate; use synthetic fixtures, no credentials or original exports in Git.

## 5.2 Project structure — proposed working baseline

Single SvelteKit application, not a monorepo. Keep routes thin, feature UI components separate from pure domain logic and storage adapters. Add files as needed rather than generating empty abstractions. Proposed directories: src/routes (root library, reader, settings); src/lib/components/{common,library,reader,settings}; src/lib/core/{importer,collections,reader,storage}; src/lib/{state,workers,styles,types}; static; tests/{unit,integration,e2e,fixtures}; .github/workflows. Use native CSS custom properties. Keep mineable reader descendants isolated from reactive chrome; validate DOM ownership strategy in early prototype.

Proposed static routes: /, /reader, /settings. Reader query parameters id, mode and page specify a locally stored collection and batch; explicit valid URL page takes precedence over saved page, and opening a collection from library resolves its saved mode/anchor. Use full-document navigation for batch/mode changes subject to Migaku testing. Missing/deleted collection or invalid params produce recoverable errors or canonical navigation. No dataset in URL.

## 5.3 Storage architecture — proposed working baseline

Database name ttsun, schema version 1 at initial implementation. Use IndexedDB via idb (proposed), localStorage for small versioned/validated global preferences, memory only for active batch and transient UI/import state. No data upload, required backend or account. Do not read entire library datasets on startup.

| Object store | Key | Content |
|---|---|---|
| collections | id | UUID, title, filename, headers, import fingerprint (proposed SHA-256 of original file bytes), import/last-opened timestamps, row/sentence/word counts, last mode, processing version, optional cover reference |
| sourceRows | [collectionId, rowIndex] | Original parsed fields, all columns preserved; zero-based row index |
| sentences | [collectionId, entryIndex] | Cleaned sentence, first source row index; associated rows where necessary |
| vocabulary | [collectionId, entryIndex] | Word text, source row index; preserve duplicates and order |
| positions | [collectionId, mode] | Zero-based entry index, optional within-entry offset, updated timestamp |
| covers | collectionId | Optional validated/resized local image Blob and dimensions/MIME |

Generated covers derived from stable collection ID/title; no blob required for them. Exact source CSV bytes are not required if parsed source rows preserve all fields and header order; retain original file separately outside app. Original file hash distinguishes identical bytes, not semantically equivalent CSV. Independent copies get new IDs. Counts and indexes must match committed derived records. Source and derived text duplication is an intentional initial tradeoff for simple bounded page queries; benchmark before optimizing.

Read library metadata and visible cover blobs only. Fetch reader entries using bounded compound-key ranges by collection and mode; do not scan unrelated entries. Use 0-based entry indices in storage, 1-based pages in UI and URL. Page p and batch size b: start=(p-1)*b, endExclusive=min(start+b,total). Saved index i maps to floor(i/b)+1. All mode is special case. Empty modes have no anchor. Save first visible entry (optional within-entry offset) with throttled scroll writes and navigation/visibility flush; protect against startup restoration overwriting saved progress. Persist modes independently; position is not vocabulary mastery. Prevent stale queued writes after collection deletion; handle competing tabs via transaction validation and documented last-active-session policy.

Validate/parse/process in worker before opening a read-write transaction. For normal imports, atomically write collection, source rows, derived entries and initial position metadata, await transaction completion before showing success. For exceptionally large imports, evaluate staging and atomic activation later, never expose incomplete collections. No arbitrary non-IDB async work inside transactions. Failed quota/import preserves existing data. Rename changes metadata only; cover replace/remove updates cover and metadata transactionally; delete collection and its associated records atomically. Close older tab connections on versionchange, show blocked-upgrade guidance; incremental migrations must not silently wipe data. No destructive fallback.

Use navigator.storage.estimate() for approximate usage, persisted()/persist() where available after meaningful user interaction; denied persistence must not block imports. Explain origin/browser/device isolation and eviction risk; manual clearing still removes data. Backup/restore remains early follow-up, not guaranteed V1 feature; advise retaining original exports. Validate preferences on read, fall back safely and surface save failures. Browser storage is not guaranteed permanent.

References: https://github.com/jakearchibald/idb ; https://developer.mozilla.org/en-US/docs/Web/API/IDBKeyRange ; https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria ; https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist .

Schema, exact record fields, import size limits, persistence behavior and performance targets are proposals pending prototype and real-browser testing. No actual database created.

## 5.4 Import engine — proposed working baseline

Use Papa Parse inside a dedicated module Web Worker (no nested Papa worker). Reference: https://www.papaparse.com/docs and https://www.papaparse.com/faq.html . All processing is local. One active import job initially; file picker and drag/drop share the same entry point. No source file or content sent to hosting, logging or telemetry.

### Pipeline and validation
1. Select file; check nonempty file, proposed UTF-8 (optional BOM), configurable safety limits and supported comma-separated format. Validate UTF-8 without silently replacing invalid bytes; do not trust MIME alone. Exact size/row/field limits TBD after memory testing.
2. Hash original bytes (SHA-256) and check existing fingerprint. Offer open existing, import independent copy or cancel; no silent replacement. Recheck duplicate status during commit to handle concurrent imports. Hash is byte identity, not semantic equivalence.
3. Parse CSV into ordered arrays (header:false, delimiter:',', dynamicTyping:false, skipEmptyLines:'greedy' proposed; retain nonblank rows, validate whitespace-only record policy). Support quoted commas, escaped quotes, embedded newlines, CRLF/LF. Header is parsed and validated separately: strip initial BOM, require unique nonempty names and Word, allow missing ExampleSentence and arbitrary additional fields. Preserve original names/order/field strings; reject ambiguous duplicate headers, malformed quotes and inconsistent field counts rather than silently dropping data. Missing optional columns are valid; blank Word cells in otherwise valid rows are retained in source data but skipped in vocabulary. Reject collections without any usable words. Report logical record numbers where possible, not misleading physical line numbers for multiline records.
4. Process each valid source row once in original order. Vocabulary: trim Word, skip blank, retain all duplicates and source row indices, assign contiguous zero-based entry indices. Sentences: trim ExampleSentence, remove matched Jiten double-asterisk delimiters while retaining enclosed target text, trim again, skip blanks, exact string dedup via Map/Set, preserve first occurrence order and source row association. Do not rewrite punctuation, case, Unicode normalization, readings or Japanese characters. Proposed malformed marker policy: retain unmatched markers and warn rather than destructively removing arbitrary asterisks. Do not render source fields as HTML or execute imported strings. No frequency sorting or filtering.
5. Prepare metadata (UUID, filename-derived title, source headers/hash, counts, processingVersion), derived lists and initial mode/positions. Default to sentence mode if nonempty, otherwise vocabulary (proposed). Generate default cover from metadata, no image upload required.
6. Atomically commit all stores as specified in 5.3, await completion before showing success and remain in library. Handle transaction abort/quota errors, preserve previous data. Failed import may be retried. Source row and derived index integrity checked before activation.

### Worker and user experience
Worker performs decoding/hash/parse/validation/deduplication; main thread coordinates UI and persistence (proposed; worker-side writes may be evaluated). Use job IDs, coarse progress events, transferable buffers where useful and avoid per-row messages. Progress phases: checking, processing, saving, complete/error/cancelled; use indeterminate progress when byte/row totals are unknown. Allow cancellation before commit; terminate worker/ignore stale responses, abort an in-flight transaction if still possible, never label committed data cancelled. Release temporary data after completion or failure. No modal required for normal import; duplicate confirmation is exceptional. Parsing in chunks is not a guarantee of bounded memory because source/derived arrays, hash buffers and dedup state still consume memory. Benchmark and enforce a safe import cap before release; revisit staged writes for large files.

### Reference sample and acceptance
Local sample re-inspected during planning: 797,527 bytes; nine headers Word, ReadingFurigana, ReadingKana, Occurences, ReadingFrequency, PitchPositions, Definitions, ExampleSentence, JmDictWordId; 3,062 rows, all words nonempty, zero inconsistent row widths; 2,790 nonempty example sentences, 272 missing; 1,692 distinct trimmed sentences after removing double asterisks, 1,098 duplicate occurrences; no odd double-asterisk counts in nonempty sentences. These are reference expectations from a separate Python CSV inspection, not results from a Ttsun implementation. Verify matched-marker cleaning and exact ordering against the local sample in development. Do not commit sample data.

Synthetic tests: BOM, CRLF, quoted commas/newlines/quotes, optional and unknown columns, malformed headers and rows, invalid encoding, blank words/sentences, marker edge cases, dedup/order, repeated spelling/different readings, HTML-like strings, hash duplicate/copy, cancellation/stale worker message, transaction failure, storage exhaustion, concurrent duplicate imports. Measure responsiveness and memory across dataset sizes before defining limits. No import engine implemented or tested in SvelteKit yet.

## 5.5 Reader engine — proposed working baseline

### Rendering and DOM ownership
Reader controller resolves collection, mode, current batch and saved anchor. Svelte manages chrome (toolbar, progress, settings and navigation). Proposed stable content adapter owns descendants of a single native HTML main region with lang=ja; create paragraphs using document.createElement and textContent, with stable data-entry-index values. No raw HTML injection, canvas, image text, custom segmentation, virtualization or lazy insertion within a batch. All entries of a batch are mounted before signaling internal readiness. Keep one paragraph per entry initially; test word boundaries and line break behavior with Migaku.

Render only when batch identity changes (collection ID, processing version, mode, range); never rebuild due to scroll, progress, theme, settings visibility or typography. Keep content container mounted when revealing/hiding menus, side panel or changing viewport. Do not reconcile or normalize extension-modified descendants, including text nodes, or use innerHTML to capture and restore them. Read stable outer entry anchors for position; verify extension preserves them, and evaluate fallback if it does not. Prototype imperative isolated subtree versus static Svelte rendering before finalizing. No dependency on undocumented extension APIs, extension presence detection or fake parse events.

### Route and navigation
Use static /reader?id=<id>&mode=sentence&page=1 (or mode=vocabulary); resolve base path correctly for deployment. Valid explicit mode/page takes precedence, missing values resolve from saved mode/anchor, invalid or out-of-range values canonicalize to valid values; unknown/deleted collection shows return-to-library recovery. Empty sentence mode offers vocabulary without inventing entries. All mode has one page when nonempty. Page is 1-based, storage index 0-based; page ranges [start,endExclusive) as defined in 5.3. Global per-mode batch preferences determine page boundaries; bookmarked page numbers may refer to different entry ranges after changing batch size. Stable anchor, not page, is source of truth for resume. Do not expose source text in URLs.

Use full document navigation for previous/next, explicit page jump, mode switch and batch-size change as initial compatibility strategy (ordinary browser location navigation, not SvelteKit client router; see https://svelte.dev/docs/kit/page-options and https://svelte.dev/docs/kit/$app-navigation). Save outgoing anchor and relevant preferences before controlled navigation; handle failure visibly with retry or explicit continuation. Save periodically so abrupt close loses minimal progress; no guarantee last async write on unload succeeds. Normal page navigation starts at first entry of requested page unless deliberately restoring; library reopen and mode switch restore target mode anchor. Manual refresh restores saved anchor if it belongs to requested page, else starts at page start. Batch-size change captures anchor, saves preference, calculates new page then reloads and restores same entry. Browser history/back-forward cache needs explicit testing; don't blindly rebuild a restored parsed DOM.

### Loading and recovery
Document shell -> load preferences and collection metadata/positions -> validate route -> fetch bounded batch -> mount native text once -> restore anchor after layout -> ready. Guard stale async loads with session tokens; ignore scroll saving until restoration completes. Show accessible loading, missing collection, storage error (retry/return) and empty-mode states. No partial batch exposed as ready. Local IndexedDB content is loaded asynchronously, so a full document navigation alone does not guarantee Migaku recognition; test manual parse and refresh in real extension. No automatic refresh loops. Browser-side UI must work without Migaku.

### Reading position and styling
Track first visible stable entry in actual reading viewport (account for toolbar occlusion); optional within-entry offset as a best-effort refinement. Use throttled scroll measurement or IntersectionObserver plus deterministic ordering, not per-scroll DOM scan; record global index, not page-local index. Suspend tracking during restoration and controlled layout changes; capture anchor before appearance/viewport change, restore after layout, and resume saves. Do not steal focus or intercept Migaku pointer events. CSS custom properties for theme/font/spacing/width; no destructive text changes. Keep hidden controls discoverable via dedicated accessible toggle; keyboard bindings provisional. Settings side panel remains outside mineable region.

### Acceptance checks
Synthetic browser extension-like DOM mutation test wraps Japanese words with spans; check same paragraph and wrapper identity after theme, font, toolbar, settings, progress and resize changes. Test textContent safety with markup-like input, contiguous full batch and source order, zero/one/partial/exact-multiple/all cases, invalid/missing URLs, explicit page vs resume, independent mode positions, changing batch sizes, refresh/history, failures and stale requests. Test real Migaku parse/dictionary/card creation/known-word stats, asynchronous loading timing, settings interactions, paragraph boundaries and navigation. Mock mutation success is not proof of Migaku compatibility. No reader code implemented or tested; exact adapter, batch-size URL semantics and anchor strategy may be refined after prototype.

## 5.6 Performance architecture — proposed working baseline

### Principles
Optimize Ttsun's own startup, data loading, rendering and responsiveness independently of Migaku processing. Do not sacrifice complete native text batches, stable DOM ownership, reliable position saving or atomic imports for speed. Desktop-first; responsive layout remains required. No claimed benchmark results.

- Static, cacheable application assets; route-based code splitting and lazy-load import-only code/worker on demand. No large UI kit, remote font requirement, unnecessary analytics, or blocking external requests in core flows. Use system Japanese fonts initially; small shared CSS tokens. Avoid stale asset/data schema mismatch during updates; service worker/PWA deferred.
- Warm library reads collection metadata/preferences only; fetch visible cover blobs on demand, optionally defer offscreen images. Never load all source rows/derived entries merely to open library. Cover processing validates image decode and limits dimensions/file size; proposed 320x480 thumbnail target (preserve aspect ratio, crop only for display); exact format/size/quality to benchmark. Revoke unused object URLs; keep originals outside app if desired.
- Reader queries only selected compound-key range, mounts complete batch once using native paragraphs, separates reactive chrome. No virtualized/lazy mineable text, no CSS content-visibility on mineable region until real extension tests demonstrate safety. Appearance changes CSS only; avoid DOM churn. Do not pre-render adjacent batches or inject hidden Japanese metadata. Full-document navigation remains baseline pending extension timing tests. Cache static assets, not parsed extension DOM.
- Worker handles import validation/hash/parse/dedup; limit concurrent jobs, avoid per-row progress events and unnecessary copies. IndexedDB commit cost and structured cloning can still create main-thread work. Benchmark main versus worker write coordination; keep transactions atomic. Bound import size/memory before release; staged writes for large imports only if necessary. Release transient data, observers, event handlers and worker resources when done.
- Scroll tracking uses stable entry anchors, throttled measurements/observer and coalesced persistence; avoid measuring every paragraph per scroll event and alternating layout reads/writes. Preserve anchor across layout changes. No unbounded entry caches or forced document-wide rerenders. Avoid expensive blur/shadow/animation and smooth scroll during restoration; respect reduced-motion.

### Batch strategy
Defaults remain provisional: 200 sentences or 500 vocabulary entries. Test sentence batches 50/100/200/500/1000 and vocabulary batches 100/200/500/1000/2000; optionally 5000/10000 word entries and display-all in controlled stress tests. Record character counts, DOM node counts and actual parse behavior; entry counts are not comparable across modes. Display-all remains explicit opt-in with warning for large collections, no invented universal Migaku limit. Use one page for all nonempty entries and no automatic infinite scroll. Do not automatically shrink/split or reorder a user's chosen batch. If results show defaults are too large, revise defaults transparently.

### Initial desktop targets (aspirational, not measured)
Use a documented reference desktop, OS, browser/version, CPU/RAM, viewport and build/commit. Production build; measure cold network/cache startup separately from warm repeat navigation. Start with synthetic sample-sized data (~3,000 rows, ~0.8 MB; no copyrighted sample committed); test 10k/50k rows and multiple collections as stress scenarios subject to safe caps. Test without extension first, then repeat with actual Migaku version/account configuration. Measure >=20 repeat runs for common warm flows where practical; report median and p95, with cold results separately and sample count. Targets apply to Ttsun only, not external parse/network completion.

| Metric | Proposed initial target |
|---|---|
| Warm library open to interactive, 20 collections | p95 <=500 ms |
| Warm reader navigation to complete batch + restored anchor, 200 sentences/500 words | p95 <=500 ms |
| Cold initial library open | <=2 s under documented network/device conditions; refine after baseline |
| Import ~0.8 MB / 3k rows, selection to committed collection | p95 <=2 s |
| UI response to toolbar/settings input | p95 <=100 ms on reference desktop |
| Main thread during ordinary navigation/scroll | investigate Ttsun-attributable tasks >50 ms; avoid repeat long tasks |
| Memory | bounded by active batch + metadata + transient import; no sustained growth across repeated navigation after settling/GC; establish measured budget later |

Targets are engineering goals, not promises or current performance. Avoid synthetic measurements that exclude real database commits, DOM mount or position restoration. Establish baseline before making hard CI thresholds; distinguish application code, browser work, extension and external network. No arbitrary fixed memory ceiling or parse-time guarantee before measurement.

### Measurement and regression
Use User Timing marks/measures for library-ready, reader-ready, import phases (decode/hash/parse/process/commit), navigation and restoration; readiness means full DOM + anchor, not extension parsed. Browser DevTools performance/memory profiles and PerformanceObserver long-task entries where supported; measure production asset sizes and first-route requests. For actual Migaku, separately record manually observed parse-ready/knownness/stat refresh, dictionary and card interactions, errors and responsiveness; no undocumented APIs or private text/known-word telemetry. Record batch length, characters, mode, browser/extension version and settings. Compare with extension disabled/enabled and record manual refresh needs; synthetic mutation tests are not a substitute. Repeat 30+ page changes/mode switches and long session scrolling to check leaks and responsiveness. Keep benchmark fixtures synthetic and results aggregate. Use Playwright for repeatable app-only measurements; avoid brittle absolute CI timing failures until stable environment/baseline exists. Investigate regressions with profiling before adding optimization complexity.

Remaining risks: asynchronous IndexedDB loading versus extension detection timing, full-document navigation startup overhead, large imports/structured clones, browser storage eviction, extension-induced DOM/layout costs, exact device-dependent limits. No performance tests executed; budgets, cover sizes and techniques are provisional implementation choices.

## 5.7 Migaku compatibility architecture — proposed working baseline

### Supported workflow and boundary
Primary target: desktop Google Chrome with the actual Migaku extension and Full Power parsing enabled for the Ttsun origin, Japanese selected. Official references: https://migaku.com/faq/getting-started ; https://migaku.com/blog/youtube/the-popup-dictionary-migaku-browser-extension ; https://migaku.com/blog/youtube/the-toolbar-on-text-sites-migaku-browser-extension ; https://migaku.com/blog/changelog (February 10 2026 Standard Release v1.28.0 introduces Plaintext Lookups vs Full Power; October 7 2025 early-access notes describe parsing improvements and warn long pages can still be problematic). Plaintext Lookups is a useful secondary dictionary-only check, not a substitute for required full parsing/knowledge indicators/statistics. Do not assert actual Ttsun compatibility from these docs. Other Chromium browsers and mobile are secondary, no guaranteed parity.

Ttsun owns import, cleaning, storage, navigation, layout, reading anchor; Migaku owns segmentation, word status, dictionary, statistics, card creation and optional sentence generation; no custom integration API, extension credentials, account access or known-word synchronization. Page DOM is the interface. Do not claim local-first prevents the independent extension from processing/transmitting text according to its own policies.

### Compatibility contract
Continue MG-01 through MG-11 in functional requirements: native selectable paragraphs, complete batch mounted, no virtualization/lazy mineable insertion, preserve text/punctuation, stable DOM after parse, refresh/resume, configurable load, no conflicting event interception/highlighting, minimal unrelated Japanese UI, no undocumented APIs. Add implementation checks: standard light DOM (not iframe/shadow DOM unless independently validated), no contenteditable reader, textContent not raw HTML, no hidden duplicate Japanese examples/metadata; keep UI labels outside reader and test whether Japanese collection titles affect stats. CSS styles scope to own containers and avoid overriding injected extension styles, pointer events, selection or popups; test stacking, toolbar occlusion, dark/sepia/typography and overlays. Avoid global keyboard interception; shortcuts optional and conflict-tested. Preserve extension-modified descendants during appearance and progress updates. Verify extension keeps outer entry anchors intact. Do not detect readiness by undocumented DOM classes, simulate extension commands or automatically refresh in a loop.

### Early compatibility proof of concept (before full UI)
Build a minimal SvelteKit static app using a synthetic Japanese fixture, two distinct batches per mode, IndexedDB and native renderer. Include a small test import or seed fixture, actual bounded async DB load, mode/page navigation, anchor persistence, theme/font/menu changes. No production bookshelf, artwork, advanced settings or finalized visual design needed. Use localhost if supported by extension and also a stable HTTPS test origin; enable extension site access explicitly, do not bypass permissions. Keep fixture synthetic in public Git. Private sample may be imported manually by user but never uploaded to public repo or test artifacts. Host app code only.

Test progressively:
A. Static HTML control page with original Japanese sentences and standalone words; validate baseline extension site access, selected language, Full Power, knownness indicators, lookup, stats, card editor.
B. SvelteKit shell loads same fixture asynchronously from IndexedDB; record when complete DOM is mounted and when parsing becomes usable. Compare first open, warm navigation, browser refresh and documented user-triggered parse/re-enable actions where available. Artificial delayed loading (e.g. 0/100/500/1500 ms) diagnostic only, not production delay. Do not assume refresh resolves a race.
C. Compare full-document batch/mode navigation vs client navigation as a diagnostic experiment; choose baseline that reliably parses and updates stats. Use deliberately different batches with distinct vocabulary/knownness and compare each with corresponding static control; do not demand arbitrary exact token counts or infer correctness solely from visual highlights.
D. Test settings/toolbar changes, resize, scroll and history without remounting parsed nodes; verify dictionary and card selection still work, no duplicate content or stale statistics after supported recovery. Test sentence card source context and standalone vocabulary card generation if available in account, never auto-create cards; user-approved disposable test card or editor verification with explicit distinction.
E. Increase batch size progressively per 5.6; document load-to-ready and separately observed extension parse-to-usable time, knownness/stat refresh, first/middle/last entry checks and responsiveness. Stop stress test if UI becomes unstable. No fixed universal maximum.

### Acceptance and fallback
Core gate: both modes parse reliably using actual supported workflow; current batch indicators/statistics correspond to current content (after documented manual refresh/reparse if necessary); dictionary interactions and card creation confirmed; appearance and scroll do not corrupt text; saved anchor survives refresh. Test repeated navigation (proposed >=10 transitions per mode across cold and warm runs) and no silent data loss. Automatic parsing preferred; user accepts manual refresh when needed, so document exactly when and whether it reliably works. If automatic parsing fails but supported manual recovery consistently succeeds, proceed with clear guidance; if parsing remains unreliable, pause full UI investment and investigate minimal static baseline vs async timing/rendering, page structure or extension settings. Plaintext-only is insufficient for core mining goal. No automatic refresh loops, unsupported extension hooks or data upload as workaround. Full app remains usable without extension, with plain selectable text and help explaining how to enable Migaku; no false parse-success status.

### Test record
Record date, build commit, URL/origin, OS/browser/version, extension version/channel, Full Power vs Plaintext, language, site permission, dataset ID (synthetic)/mode, entries and characters, navigation type, load and observed parse timings, highlight/lookup/stat/card outcome, recovery needed, anchor preservation, notes. Use pass / pass with documented manual recovery / fail / not tested. Avoid private vocabulary/knownness data, screenshots with account details or credentials in public repo; aggregate/redacted results only. Real user-side Chrome session with installed extension/account is required; automated mock DOM tests cannot certify compatibility. No proof of concept created or extension tests executed yet.

## Remaining architecture decisions

5.8 testing; 5.9 deployment. No implementation, benchmark or real extension test yet.
