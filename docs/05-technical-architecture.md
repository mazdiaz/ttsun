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

## Remaining architecture decisions

5.2 Project structure; 5.3 storage architecture; 5.4 import engine; 5.5 reader engine; 5.6 performance; 5.7 Migaku compatibility; 5.8 testing; 5.9 deployment. No implementation, benchmark or real extension test yet.
