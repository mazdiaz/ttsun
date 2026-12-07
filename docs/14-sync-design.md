# Phase 14.4 — Private local-first synchronization proposal

Status: architecture approved; [synthetic prototype candidate](14-sync-prototype.md) under review. No real library implementation, cloud resources, billing changes, data upload or deployment. Based on current main (3476e63).

## Goal

Import a personally selected Jiten title on localhost, then read it on the existing protected Ttsun website on phone/tablet or another computer. Jiten hosted CSV rejection (HTTP 418) remains a separate unresolved issue; sync does not request Jiten or retry rejected requests. Only user-authorized existing local collections are transferred. Preserve attribution and personal-use limits.

## Current constraints

- IndexedDB ttsun v2 contains collections, sourceRows, sentences, vocabulary, positions and covers. Collection IDs are random UUIDs, fingerprints identify matching CSVs but independent copies are intentional. Study position and bookmarks are on Collection, while sentence/vocabulary positions are separate records. Reader and library preferences use localStorage.
- Backup v1 validates up to 128 MiB and restores missing IDs without overwriting originals. Keep that safety behavior; backup is not a live merge protocol.
- Existing origin http://localhost:5173 and stable hosted origin https://phase8-acceptance-ttsun.mazdiaz.workers.dev must remain stable; version URLs have separate browser storage. Reader never depends on network to open downloaded content.
- Cloudflare Access already guards both Workers. Reuse verified JWT issuer/audience and owner-only policy, not caller email headers. Existing private Jiten handler remains unchanged.
- Browser cross-site requests to Access may fail on unauthenticated OPTIONS and third-party cookies. Do not weaken Access or expose service credentials to the browser to solve this.

## Proposed storage

Initially use a separate SQLite-backed LibrarySync Durable Object, distinct from JitenQuota, per protected sync environment. No R2/D1 provisioning or billing upgrade in initial scope. Cloudflare currently documents 1 GB per free-plan SQLite object; impose much lower application limits, proposed 256 MiB live data and 512 MiB total staged/retained data, 256 KiB chunks, bounded requests and quota enforcement. Confirm actual plan and Wrangler preview resource isolation before deployment. If later capacity or cost requires R2, present pricing and request owner approval before enabling billing. Do not bind test/diagnostic or unrelated previews to real personal data.

Separate immutable collection payloads (source rows, derived entries, covers) from mutable per-field metadata. Content transferred as a versioned manifest and individually hashed bounded chunks; staged upload, validation, final atomic manifest commit; never expose incomplete objects. Download only changed collections or metadata. Use canonical JSON/UTF-8, SHA-256, explicit schema versions, exact record counts and bounded decoded lengths; retain existing validated backup/import machinery where practical. Keep original IDs and processing version; no reimport through Jiten. Cloud server data is protected by Access and provider storage controls; not end-to-end encrypted. Obtain explicit opt-in before any personal data leaves browser.

## Localhost authentication and transfer

Hosted client uses same-origin authenticated /api/sync/*, verifies Access on every operation and requires an intent header. No public endpoints, no wildcard CORS, no Jiten key, no Access JWT/service token in localhost or repository. Hosted page offers first-class sync settings, with an explicit device/user confirmation.

Localhost cannot assume it can use the hosted login cookie. First implement a top-level hosted sync bridge opened by an explicit click, following authentication. Exchange versioned messages with exact source window, exact stable origin and exact http://localhost:5173, a one-time random handshake and scoped transfer session. User explicitly approves connection on hosted page before sending any personal data. Host bridge makes same-origin authenticated requests; no tokens cross the bridge. No transfer to version-specific or diagnostic URLs. Validate every message, byte/count limits and sequence; do not transmit data if origin or source mismatch. Test popup blockers, COOP/opener behavior, expired Access session and mobile/Brave constraints before promising seamless operation. If the login flow severs the opener, sign in to the stable hosted site first and reopen bridge; if unsupported, use explicit export/import until a reviewed alternate pairing scheme exists. No automatic token workaround or Access bypass.

Hosted-to-hosted synchronization can occur automatically while page open after opt-in. Localhost automatic synchronization is possible only with a live authorized bridge; no background promise after windows close. First version offers Sync now and shows connection status; bridge auto-sync is a later gated enhancement.

## Reconciliation and consistency

1. First sync shows local and cloud inventory, bytes and changes; user chooses initial upload/download/merge and confirms. Never infer deletion from a missing record. Existing matching fingerprints with different UUIDs prompt a choice (link or preserve independent copies); never silently combine progress.
2. Use persisted per-device ID, base revision, stable operation ID, server revision and idempotent acknowledgment. Server serializes manifest updates; retry only on transient sync transport failure with backoff, never Jiten.
3. Offline writes remain local. Record mutations transactionally in an outbox (schema upgrade must preserve six existing stores, version guard); apply remote data transactionally and avoid echoing remote changes. Preserve original entry indexes.
4. Sentence, vocabulary and Study position are independent. On nonconflicting updates apply the change; simultaneous edits since common baseline require choosing the position, including intentional backward movement. Do not blindly use max index or client clock.
5. Bookmark additions/removals use stable identities (collection, mode, index) and tombstones; resolve concurrent add/remove explicitly or documented deterministic removal-wins policy. Independent duplicate collections remain separate.
6. Renames/covers use separate revisions; concurrent edits visible to owner. Collection deletion sync deferred until explicitly approved and tested, with tombstones, recovery and confirmation; default no remote deletion. Preferences initially device-specific, later opt-in sync of selected shared settings (theme/width/orientation often device-specific). No extension credentials or unrelated browsing data.
7. Local read/write paths must not wait for cloud. Debounce position writes and sync metadata, do not fetch on every scroll or page change. Never alter native reading DOM, top clearance or Migaku behavior.

## UI direction

Quiet Editorial Settings → Sync: status (Off/Connected/Offline/Needs sign-in/Conflict), last successful sync, pending changes, estimated cloud usage, Sync now, connect/disconnect this device, review conflicts. Initial opt-in states explain exactly what is uploaded. Library badge or quiet indicator for pending changes; no persistent overlay on reader. Device-specific appearance defaults remain local. Use established Figma tokens and 44px touch targets. Design desktop/mobile states before implementation; no new design frames yet.

## Delivery gates

14.4a — Architecture review (this document). Confirm initial quota, manual opt-in, no remote delete and localhost bridge approach.
14.4b — Prototype bridge and storage in isolated synthetic test environment; verify Access, origin/message checks, preview isolation, bounded storage and no secret leakage; no real library data.
14.4c — One-click collection transfer for local ↔ hosted; explicit initial merge, resumable chunk staging, duplicate/copy semantics, no delete propagation. First usable goal: import locally then access same collection on phone.
14.4d — Per-mode reading positions and bookmarks; conflict detection, offline outbox, idempotency and concurrent devices.
14.4e — Optional auto-sync when connection is active, preferences selection, deletion/recovery review, performance and mobile acceptance.
14.4f — Owner review, synthetic failure testing (wrong origin/token, quota exhaustion, interrupted upload, stale revision, duplicate retry, concurrent tabs, offline reconnect, older schema, no cross-preview access), backup and restore, real Migaku and local/phone use. Deploy only after explicit approval. Stop on failed validation and keep local data.

## References

- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/cors/
- https://developers.cloudflare.com/r2/pricing/
