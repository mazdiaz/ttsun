# Roadmap

| Phase | Status |
|---|---|
| 1 Vision & concept | Specified |
| 2 Application design | Specified |
| 3 Functional requirements | Specified (working draft) |
| 4 UI/UX design | Specified (working baseline) |
| 5 Technical architecture | Specified (hosting provider/domain and license pending) |
| 6 Development | Next: early Migaku proof of concept |
| 7 Real Migaku compatibility testing | Pending |
| 8 Deployment | Pending |

## Development sequence (proposed)
1. Early technical proof of concept: local import + plain HTML reader + real Migaku parsing and navigation. Use findings to refine architecture before heavy UI development.
2. Implement import/processing and persistence.
3. Implement flat library and resume behavior.
4. Implement both reader modes, pagination, preferences and focus controls.
5. Add error recovery, accessibility and performance checks.
6. Test real desktop Migaku workflow and cross-browser behavior; verify responsive mobile/tablet layouts without requiring mobile extension parity; deploy only after core acceptance checks.

No release dates or guarantees have been set. SvelteKit is the selected framework; supporting dependencies and deployment details remain open. Phase completion means planning specified, not implemented. Keep documentation updated as decisions change.
