# Roadmap

| Phase | Status |
|---|---|
| 1 Vision & concept | Specified |
| 2 Application design | Specified |
| 3 Functional requirements | Specified (working draft) |
| 4 UI/UX design | Specified (working baseline) |
| 5 Technical architecture | Specified (Cloudflare Workers Static Assets confirmed; workers.dev URL strategy approved; MIT approved subject to review; exact hostname pending) |
| 6 Development | Implemented through Phase 6.8 and verified locally |
| 7 Real Migaku compatibility testing | Project owner confirmed Full Power on the updated reader in Brave |
| 8 Deployment | Static release candidate verified locally; first CI run passed. Cloudflare Workers Static Assets confirmed; workers.dev URL strategy approved; exact hostname and production approval pending. |

## Development sequence (proposed)
1. Early technical proof of concept: local import + plain HTML reader + real Migaku parsing and navigation. Use findings to refine architecture before heavy UI development.
2. Implement import/processing and persistence.
3. Implement flat library and resume behavior.
4. Implement both reader modes, pagination, preferences and focus controls.
5. Add error recovery, accessibility and performance checks.
6. Test real desktop Migaku workflow and cross-browser behavior; verify responsive mobile/tablet layouts without requiring mobile extension parity; deploy only after core acceptance checks.

No release dates or guarantees have been set. See [development progress](development-progress.md) for implementation and verification results. Cloudflare Workers Static Assets is confirmed; the free workers.dev URL strategy is approved; MIT is approved subject to third-party license review. The exact hostname, license implementation and production approval remain open.
