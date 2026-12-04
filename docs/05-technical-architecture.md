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

## Remaining architecture decisions

5.4 import engine; 5.5 reader engine; 5.6 performance; 5.7 Migaku compatibility; 5.8 testing; 5.9 deployment. No implementation, benchmark or real extension test yet.
