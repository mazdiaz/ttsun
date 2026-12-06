# Cloudflare deployment

Ttsun serves the SvelteKit static build at the root of a Cloudflare Workers Free `workers.dev` HTTPS origin. Wrangler uses `build/` as the asset directory. Directory indexes have trailing slashes and unknown files return HTTP 404. Cloudflare's default cache policy revalidates HTML and build metadata. The `_headers` file makes SvelteKit's fingerprinted files immutable for one year. [Static asset routing](https://developers.cloudflare.com/workers/static-assets/routing/static-site-generation/) · [Static asset headers](https://developers.cloudflare.com/workers/static-assets/headers/)

## Build the candidate

Use Node.js 24 and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm check
pnpm test
pnpm test:cloudflare
pnpm exec wrangler deploy --dry-run
```

`pnpm test` creates `build/`. The Cloudflare tests run that output through Wrangler's local asset runtime. The dry run validates packaging without Cloudflare authentication. The GitHub Actions workflow runs both suites and saves the static build artifact. Use synthetic data for all acceptance testing.

### Phase 9 candidate

The local candidate was packaged from application commit `15518ff` after the standard Chromium suite, Wrangler-local checks, and dry run passed. The static build identifier is `1796437501049`. The [Phase 9 review](phase-9-review/README.md) records the package checksum and comparison to the previous build. An update to the stable acceptance preview requires separate owner approval. Its previous staging deployment is `463af2e7-7163-4e03-a587-c9714296f153` (build `1796432977761`, commit `01a12d6`).

## Authenticate and publish an HTTPS preview

1. In **Workers & Pages**, select the intended Cloudflare account on Workers Free. If needed, set its free `workers.dev` subdomain. Keep the subdomain and the configured `ttsun` Worker name stable once chosen. [Cloudflare `workers.dev` setup](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
2. Run `pnpm exec wrangler login` in the checkout and authorize Wrangler in your browser. Run `pnpm exec wrangler whoami` to confirm the account. If Wrangler needs an explicit account ID, set `CLOUDFLARE_ACCOUNT_ID` in the local shell. Keep OAuth credentials and tokens out of the repository and GitHub Actions. [Wrangler authentication](https://developers.cloudflare.com/workers/wrangler/commands/general/#login)
3. With the checked build in `build/`, run `pnpm exec wrangler preview --name phase8-acceptance --ignore-base-config`. Record the returned stable Preview URL and the build commit in [development progress](development-progress.md). If the upload succeeds without a URL, enable **Preview** for the Worker in **Domains** and keep its production route disabled. Preview URLs are public by default, so use the synthetic app fixtures. Repeat with the same Preview name and use its stable URL for update testing. [Cloudflare Worker Previews](https://developers.cloudflare.com/workers/previews/get-started/) · [Preview domain settings](https://developers.cloudflare.com/workers/previews/custom-domains/)

The stable [acceptance preview](https://phase8-acceptance-ttsun.mazdiaz.workers.dev/) uses the Cloudflare account's free `mazdiaz.workers.dev` subdomain. The assigned production hostname is `https://ttsun.mazdiaz.workers.dev`, and its route is disabled pending approval. The preview, localhost and production each have their own IndexedDB and localStorage. Import important collections only after confirming the live production origin. Keep the origin unchanged across production releases.

## Manual acceptance on HTTPS

- [ ] In Chrome and Brave where available, record the browser version, Migaku version, HTTPS origin and build commit. Open the home and Settings pages, then open a saved collection through a direct reader URL. Verify the slash redirect preserves `id`, `mode` and `page`, and that JavaScript and CSS load on refresh.
- [ ] Import a synthetic CSV with enough entries for several batches. Enable Japanese and **Full Power** in Migaku. In both sentence and vocabulary mode, confirm highlights, current-page known-word statistics and dictionary popups.
- [ ] Verify Previous, Next, page jump and mode switching. Change typography and each mode's batch size. Confirm highlights and statistics match the current batch and that the reader keeps the current entry where applicable.
- [ ] With the owner's approval, save a disposable flashcard from a synthetic entry and confirm it appears in the chosen destination. Record card-editor and actual save results separately.
- [ ] Set a distinctive theme, per-mode batch sizes and different positions in both modes. Rebuild and upload an updated candidate to the same named preview. Open the same stable HTTPS origin in the same browser profile. Verify the collection, theme, batch sizes and each mode's position survive. Record both builds.
- [ ] Record which checks passed, required a refresh, failed or remain untested. Keep app-only checks separate from real Migaku results.

## Production approval

Production requires explicit approval from the project owner for the verified candidate. After approval, run `pnpm exec wrangler deploy` from the approved checkout with the tested `build/`. Confirm the exact HTTPS URL returned by Wrangler and record it with the commit and Cloudflare version ID in [development progress](development-progress.md). Verify direct links, asset requests and Migaku on that origin with synthetic data before importing an important collection.

For rollback, record the last working Cloudflare version and verify it can read the browser database schema before rolling back in Cloudflare. Rollback changes hosted files. Browser data stays in IndexedDB and localStorage. [Cloudflare rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

## Private Access and Jiten integration (Phase 14)

The owner activated Zero Trust on 2026-12-06, configured the team domain and confirmed an authenticated login to the existing acceptance preview. A Worker-destination Access application covers both existing Ttsun Workers (including previews), with one exact owner email allow rule and 24h session. Never weaken this policy or publish an unprotected alternate route. Production route remains disabled until approved.

The candidate adds a small Worker handler only for /api/jiten/*; all static asset routing is retained. It requires a Cloudflare-verified native Access identity or, for Static Assets where Cloudflare does not propagate ctx.access, a valid RS256 Access assertion signed by the pinned team JWKS, with exact issuer and application audience, valid lifetime and user identity. POLICY_AUD and ACCESS_ISSUER are public configuration identifiers, not credentials. The owner-only Access policy remains required. No bypass header or local auth exception. Hosted clients use same-origin requests; localhost keeps direct public Jiten requests. The fixed search, detail and CSV export paths reconstruct validated requests; no arbitrary upstream URL, account routes, proxy of covers or forwarding browser credentials. An optional owner-supplied JITEN_API_KEY secret is used only for validated CSV exports to the fixed Jiten API host. Only explicit user action, no retries/crawling, no API cache or stored decks. A SQLite-backed Durable Object retains only rolling-minute request timestamps (40 total / 10 CSV per minute per deployment); upstream 429/403 respected. Separate preview quotas do not guarantee an account-wide limit across deployments; use one active instance for imports. Cover fetch remains unchanged, manual CSV fallback retained. No sync. See [Jiten API rules](https://jiten.moe/guides/api-and-scraping), [API guide](https://jiten.moe/guides/using-the-api), [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

Run pnpm check, pnpm test, pnpm test:worker, pnpm test:cloudflare, pnpm exec wrangler deploy --dry-run. After CI and explicit preview update approval, build the verified checkout and use pnpm exec wrangler preview --name phase8-acceptance --ignore-base-config; confirm existing origin and Access policy before sending any live Jiten request. Verify unauthenticated redirect/denial for both static and API endpoints (including version/preview URLs), authenticated search, one selected CSV, failure handling and existing local data. Never log Access tokens, personal identities, search queries or imported CSV. Do not deploy to production until separately approved. If preview CLI does not apply the SQLite migration/binding, stop rather than exposing a public or unmetered handler.

### Optional authenticated CSV export trial

Jiten returned HTTP 418 on the anonymous hosted CSV request; its exact reason is not documented, and the owner has contacted the developer. Jiten documents personal API-key authentication via X-Api-Key ([guide](https://jiten.moe/guides/using-the-api)). After passing CI, deploy the reviewed candidate to the existing protected acceptance preview using the established procedure. Generate/copy the personal key in Jiten Settings → Advanced → API Key, then use the interactive terminal command `pnpm exec wrangler preview secret put JITEN_API_KEY --name phase8-acceptance` to store it only on that preview. Do not put the key in Git, wrangler.jsonc, client code, screenshots, command arguments, chat, logs or Previews Base. The key grants full Jiten account access; regenerate it if exposed. No key is needed for search, details, local development or manual imports. No authentication downgrade, alternate origins, automatic retries or rate-limit changes. Test one selected volume. If Jiten still declines the request, stop and await the developer's guidance. Remove the test secret with `pnpm exec wrangler preview secret delete JITEN_API_KEY --name phase8-acceptance` if the trial is unsuccessful or no longer needed. No production secret is configured or authorized by this change.
