# Roadmap

| Phase | Status |
|---|---|
| 1 Vision & concept | Specified |
| 2 Application design | Specified |
| 3 Functional requirements | Specified (working draft) |
| 4 UI/UX design | Specified (working baseline) |
| 5 Technical architecture | Specified with Cloudflare Workers Static Assets and MIT for original code |
| 6 Development | Implemented through Phase 6.8 and verified locally |
| 7 Real Migaku compatibility testing | Project owner confirmed Full Power on the updated reader in Brave |
| 8 Deployment | Cloudflare HTTPS preview is live. The owner confirmed hosted Migaku Full Power in Brave. Disposable card saving, live Chrome verification and production approval are pending. |
| 9 UI/UX refinement | Quiet Editorial working direction approved (D21); bookshelf direction approved (D22); reader working direction recorded (D23); quick settings direction recorded (D24); global settings direction recorded (D25); responsive and interaction direction recorded (D26); consolidated [design system](09-design-system.md) approved (D27); [Codex handoff](09-codex-handoff.md) ready; initial redesign branch exists; Figma visual reference established (D28), floating reader controls approved (D29), Figma Revision 4 accepted for correction pass (D30); [Figma reference](09-figma-review.md); first [correction candidate](phase-9-correction-review.md) on the redesign branch; draft PR #1; new CI, rendered review and live Migaku checks pending. Phase 8 release gates remain in effect. |

## Development sequence (proposed)
1. Early technical proof of concept: local import + plain HTML reader + real Migaku parsing and navigation. Use findings to refine architecture before heavy UI development.
2. Implement import/processing and persistence.
3. Implement flat library and resume behavior.
4. Implement both reader modes, pagination, preferences and focus controls.
5. Add error recovery, accessibility and performance checks.
6. Test real desktop Migaku workflow and cross-browser behavior; verify responsive mobile/tablet layouts without requiring mobile extension parity; deploy only after core acceptance checks.

See [development progress](development-progress.md) for implementation and verification results and the [deployment guide](deployment.md) for hosted acceptance and production approval.
