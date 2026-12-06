# Decision log

## Confirmed direction (through Phase 5.1)
| ID | Decision | Rationale |
|---|---|---|
| D01 | Separate project named Ttsun | Distinct from existing jiten-migaku-miner |
| D02 | Specialized Japanese mining reader | Avoid general learning platform |
| D03 | Jiten exports as initial source, Migaku as mining engine | Reuse established tools |
| D04 | Ttsu as primary UX/behavior reference | Fast, responsive reader experience |
| D05 | Flat library initially, import stays in library | Match Ttsu; folders later |
| D06 | Continuous lists, reliable parsing over seamless transitions | User prefers scanning and accepts refresh |
| D07 | Preserve original CSV order | User uses Jiten default deck-frequency export |
| D08 | Horizontal first, vertical later | Simpler list reader; vertical desired eventually |
| D09 | Both sentence and vocabulary modes from v1 | Migaku can generate examples when needed |
| D10 | GitHub repository is project source of truth | Preserve planning and code together | 
| D11 | Ttsu-like classic visual identity (option A) | Familiar, compact, functional interface rather than modern dashboard styling |
| D12 | Generated covers plus optional custom local covers in V1 (A+B) | Preserve immediate import and personalize the bookshelf |
| D13 | Reader controls hidden by default | Distraction-free Ttsu-like mining experience |
| D14 | Quick reader settings use a side panel in V1 | Live appearance adjustments while reading; customizable placement/layout deferred |
| D15 | Desktop-first development with responsive mobile/tablet layouts | Prioritize desktop Migaku workflow without separate applications or mobile extension parity |
| D16 | SvelteKit with Svelte 5, TypeScript and Vite; local-first IndexedDB direction | Follow Ttsu's technical foundation while building an independent lightweight mining reader |

## Confirmed deployment decision (Phase 8.1)

| ID | Decision | Rationale |
|---|---|---|
| D17 | Cloudflare is the hosting provider | Project owner reconfirmed the previously agreed provider on 2026-12-05; retain the portable static architecture. Workers Static Assets was subsequently approved in D18. |
| D18 | Deploy the static build on Cloudflare Workers Static Assets | Project owner approved the proposed method on 2026-12-05. Serve the existing static SvelteKit output without adding a Worker script, SSR or a backend. Canonical hostname strategy was subsequently approved in D19; production promotion remains separate. |
| D19 | Use the free Cloudflare workers.dev HTTPS hostname initially | Project owner selected option A on 2026-12-05 for the personal-use release. No custom domain purchase. Confirm the exact assigned hostname during setup and keep it stable for browser-local storage; implement and test backup/restore before a future origin migration. |
| D20 | MIT License for Ttsun's original code | Project owner approved on 2026-12-05. The [Phase 8 license review](license-review.md) confirmed attribution and recorded the upstream notices shipped with the build. |

## UI/UX refinement (Phase 9)

| ID | Decision | Rationale |
|---|---|---|
| D21 | Quiet Editorial as the working visual direction | Owner agreed to explore a warm, modern reader-first refinement of D11, not a dashboard redesign. Preserve D04, D05, D12–D16 and the functioning mining workflow. Individual tokens and screen layouts remain proposals until reviewed. |
| D22 | Approve the Quiet Editorial bookshelf direction | Owner approved the bookshelf concept on 2026-12-05. Retain flat grid/list, generated and optional custom covers, import, search/sort, accessible management, local storage and reading-position indicators. Exact implementation sizing and tokens remain adjustable. |
| D23 | Carry forward the reader layout direction | Owner continued from the reader concept on 2026-12-05. Working design: minimal default chrome, expanded top/bottom controls on demand, separate appearance side panel, continuous text canvas, existing typography defaults, navigation and independent positions. Final sizing and Migaku/viewport regression checks remain required. |
| D24 | Carry forward the quick settings direction | Owner continued to global settings on 2026-12-05. Appearance and Mining tabs, visual selectors and range controls reuse existing preferences; appearance applies immediately, batch settings explicitly apply. Preserve defaults, validation, DOM identity, anchors and Migaku compatibility. Exact dimensions and controls remain subject to regression checks. |
| D25 | Carry forward the global settings direction | Owner continued from global settings on 2026-12-05. Categorized Appearance, Mining, Library, Data & storage and About; shared preference controls, live preview on settings route, clear local-storage explanation and confirmed settings-only reset. No feature or preference schema expansion. |
| D26 | Carry forward responsive and interaction refinement | Owner continued to design-system consolidation on 2026-12-05. Fluid desktop-first layouts, accessible interaction states, restrained chrome-only motion, accurate import feedback and regression checks. Exact sizes remain adjustable. |
| D27 | Approve Quiet Editorial v1.0 implementation baseline | Owner gave go-ahead on 2026-12-05. Codex may implement the documented UI refinement incrementally, preserving the working reader engine and data. Exact visual details may be adjusted for verified accessibility/performance/Migaku reasons. Hosted preview updates and production promotion remain separate approvals. |
| D28 | Use Figma as visual source of truth after acceptance | Owner chose editable Figma designs before further Codex redesign; GitHub remains authoritative for code and functional/architectural requirements. Visual baseline accepted in D30; working-build acceptance remains pending. |
| D29 | Replace reader header with floating bottom-corner controls (Option B) | Owner reported Migaku top toolbar blocks reader actions; owner confirmed dictionary popup adjusts above/below sentences and accepted revised design. Supersedes D23 header positioning only. Live collision and scroll/anchor testing remain required. |

| D30 | Approve Figma Revision 4 as the visual implementation baseline | Owner accepted the updated design on 2026-12-05 and authorized a correction pass on the existing Phase 9 branch. D28–D29 now govern visual implementation; deviations require documented rationale and rendered review. Final working-build acceptance, merge, hosted preview update and production promotion are separate gates. |

## Proposed working implementation choices
Local-only v1, CSV first, first-occurrence sentence deduplication, missing sentence omission, preserve original rows, independent positions and batch sizes, full-page navigation, plain HTML, auto-save, compact 8px spacing, Gothic 22px, system theme, width 900px, 200 sentences/500 words, IndexedDB + localStorage, grid/list library, no custom dictionaries/known-word tracking/cards. Accepted as working direction where not explicitly rejected; not all defaults were individually approved.

## Open decisions
Final rendered design acceptance and branding refinements, exact reader control sizing and future keyboard bindings, duplicate written-form display, exact batch limits, storage migration/backup design, and hosted Migaku parsing timing and compatibility. See [development progress](development-progress.md) for the assigned hostname, implemented versions and browser checks.

Update this log for significant decisions; mark superseded decisions rather than silently rewriting rationale.

## Phase 10 decision
D31: Owner approved backup/restore, collection search, bookmarks and vertical reading as the next foundational feature set after confirming no problems so far in hosted daily use. Implement incrementally. Proposed ordering and safe restore semantics are documented in the roadmap; no automatic production or preview deployment.

D32: Owner authorized future GitHub merges without individual confirmation. Merge reviewed implementation after CI passes; do not bypass failing checks. Hosted preview and production deployments remain separately authorized. This supersedes the per-merge approval requirement in D27/D30 only.

## Phase 13 decisions (2026-12-06)

D33: Owner selected hybrid library controls (C), dedicated Jiten import (B), compact editorial Study cards (B), and continued reader/settings/design consolidation. [Phase 13 specification](13-design-spec.md) is the working visual implementation baseline, superseding Phase 9 visual targets only where inconsistent. Existing functionality and architecture remain authoritative. Preserve native reader gutters, CSS amber highlights, actual font stacks and data. Consolidated sizing and responsive rules are working implementation choices subject to verified accessibility/performance/Migaku adjustments. Owner authorized preparing the specification and Codex handoff; rendered application acceptance remains outstanding. D32 CI/merge and separate hosted deployment gates still apply.

D34 (2026-12-06): Owner requested private multi-device hosting followed by Jiten API integration. Cloudflare Access owner-only policy configured for both Ttsun Workers; owner confirmed login. Supersedes D18 static-only architecture and Phase 12 no-server-relay decision narrowly for the documented public Jiten search/detail/CSV calls inside authenticated Ttsun. Jiten published personal-project rules permit documented API use within limits; no public relay, commercial access, scraping, credential forwarding or origin spoofing. No server-side library storage/sync. Candidate requires CI and private preview verification; production separate.

D34 follow-up: owner authorized testing Jiten's documented personal API-key authentication after contacting the developer about HTTP 418. Optional server-only key for fixed CSV exports only, in the existing protected acceptance preview; no access to account mutation routes, no automatic fallback/retry, same quota, no restriction circumvention. Stop if denied and follow developer guidance. This is not confirmation that the 418 will be resolved.
