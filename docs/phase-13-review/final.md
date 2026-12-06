# Phase 13.8g — integrated review candidate

This is the candidate for owner review, not a release acceptance report. The 13.8a–c checks were recorded by Codex; Study PR #34 passed GitHub Actions run 47624980121 and was merged. The remaining changes are on feat/phase-13-8-final-review. See PR #35 for the current checks. No deployment was performed.

## Local review
Check out the candidate in a clean worktree, using the repository's pinned Node and pnpm versions. Run pnpm install --frozen-lockfile, pnpm exec playwright install chromium (if necessary), pnpm check, pnpm build, pnpm test, pnpm test:cloudflare, pnpm exec wrangler deploy --dry-run. To inspect the built application locally, use pnpm preview. Use the same origin/port for persistence comparisons; do not clear real browser data. Use synthetic CSV and disposable backups. A CI artifact is a candidate, not evidence of live extension compatibility.

## Owner acceptance checklist
- [ ] Library: long series title, original volume labels and gaps, representative cover, grouped/flat and list/grid, partial batch selection and cancellation.
- [ ] Jiten: real search/URL and selected parts, actual download/save state, duplicate decision, cancelled/partial operation, manual CSV fallback.
- [ ] Study: original indices, filter counts and reset, settings, native ruby and pitch, amber highlights, narrow and long entries.
- [ ] Reader: all three modes; right-to-left vertical navigation, page jumps, bookmarks and search; hidden/focus controls; batch sizes and position retention.
- [ ] Settings: desktop sidebar/mobile selector; live appearance preview; storage estimate and unavailable state; restore cancel, duplicate skip, opt-in preferences, invalid backup.
- [ ] All screens: light/dark/sepia/system; 320/390/768/1024/1440/1920 CSS px, 200% browser zoom, keyboard and touch, no unintended horizontal overflow.
- [ ] Compare with [Figma index](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=70-688). Record screenshots and any discrepancies.
- [ ] Verify same-origin upgrade and independent saved positions using a disposable profile; compare static size and reader-ready timing against the Phase 13.8a baseline.
- [ ] Test actual Migaku Full Power in Brave and Chrome (if available), both orientations and all modes. Check dictionary popup, highlight, refresh and top clearance. Save a disposable card only with explicit approval.
- [ ] Review CI and actual visual results before merge or any hosted preview update.

## Known deviations / limits
Preserve the current reader's expanded startup control behavior required by existing tests, rather than changing default visibility. The mobile quick settings panel retains a full-height overlay for safe interaction; native reading DOM and anchor geometry remain unchanged. Existing native font stacks, dynamic pitch graphs, icons and amber highlights take precedence over illustrative Figma assets. No direct local browser/visual comparison or performance measurement was possible in the chat environment. Record actual results rather than marking the checklist complete from mockups or passing CI alone.
