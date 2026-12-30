# Ttsun

A fast, lightweight, local-first Japanese vocabulary and sentence mining reader inspired by [Ttsu Ebook Reader](https://reader.ttsu.app/), designed for [Jiten](https://jiten.moe/) vocabulary exports and the [Migaku](https://migaku.com/) browser extension.

## Goal

Turn exported vocabulary datasets into clean, customizable Japanese reading pages so learners can quickly identify unfamiliar words and mine them with Migaku.

**Workflow:** Jiten CSV → Ttsun local library → sentence or vocabulary reader → Migaku parsing and flashcards.

Ttsun is a separate project, not a replacement for Jiten or Migaku. It does not need its own dictionary, tokenizer, known-word tracker, AI sentence generator or flashcard engine.

## Project status

Phase 9 brings the Quiet Editorial redesign to the bookshelf, reader, and settings. Open a collection and select **Show reader controls** for navigation and focus mode, or **Quick settings** to adjust appearance and batch sizes. The bookshelf’s **Settings** link opens global preferences. Local candidate checks and the remaining hosted Migaku acceptance steps are recorded in the [Phase 9 review](docs/phase-9-review/README.md).

## Documentation

- [Project vision](docs/01-project-vision.md)
- [Application design](docs/02-application-design.md)
- [Functional requirements](docs/03-functional-requirements.md)
- [UI/UX design](docs/04-ui-ux-design.md)
- [Quiet Editorial design system](docs/09-design-system.md)
- [Technical architecture](docs/05-technical-architecture.md)
- [Decision log](docs/decision-log.md)
- [Roadmap](docs/roadmap.md)
- [Backlog](docs/backlog.md)
- [Development progress](docs/development-progress.md)
- [Cloudflare deployment and HTTPS acceptance](docs/deployment.md)
- [License review](docs/license-review.md)

## Initial scope

CSV import, flat persistent local library, horizontal sentence and vocabulary modes, original CSV order, cleaned and deduplicated sentences, configurable batches, automatic independent reading positions, and reader appearance settings. Ttsu is the behavioral and visual reference, not a commitment to fork its source. The V1 design is desktop-first with responsive mobile/tablet layouts, generated and optional custom covers, hidden-by-default reader controls and an on-demand settings side panel.

The current importer accepts UTF-8 comma-separated files with a `Word` header and optional `ExampleSentence` header. Identical files can reopen the saved collection or create an independent copy. The prototype caps an import at 10 MiB, 50,000 records plus the header, and 500,000 fields. Use localhost or HTTPS. Collections stay in the browser profile and origin where they were imported. **Browser storage** shows estimated usage and offers a request for persistent storage. Keep the original exports if you need to reimport them.

## Development notes

Use Node.js 24 LTS and pnpm 11.25.0.

### Windows one-click launcher

After installing Git, Node.js and pnpm, double-click [Start Ttsun.bat](Start%20Ttsun.bat) in the repository root. On a clean `main` branch, the launcher updates with `git pull --ff-only`. On other branches or with local changes, it skips the update and runs your current checkout. It installs dependencies from the pinned lockfile and opens [Ttsun](http://localhost:5173/) in your default browser.

Keep the terminal open while reading. Press Ctrl+C to stop. The launcher stops on update or install errors and port conflicts. Use your usual browser profile and the same localhost address and port to access your existing library.

### Manual startup

```sh
pnpm install --frozen-lockfile
pnpm dev --host 127.0.0.1 --port 5173 --strictPort
```

Open [the development server](http://127.0.0.1:5173/). Use `pnpm check` for Svelte and TypeScript diagnostics, `pnpm build` to generate `build/`, and `pnpm preview` to preview production output. Install the test browser with `pnpm exec playwright install chromium` and run `pnpm test` to build and exercise the production preview.

### AI assistance in Study Mode

On Windows, open PowerShell in the checkout and run the manual startup commands above. If your library is already saved at `http://localhost:5173/`, use `pnpm dev --host localhost --port 5173 --strictPort` and open that same address in your usual browser profile.

1. Open **Settings → AI Assistance**. Enable AI assistance, enter a Groq API key, select **Save key**, and use **Test connection** to check the selected model against your Groq account. Qwen 3.8 27B is selected by default.
2. Open a collection in **Study**. Select **Translation** or **Explanation** beneath an example to generate or reveal that answer. Select the same control again to hide it. The **⋯** menu lets you regenerate a visible answer.
3. Use AI settings to select the Compact or Editorial layout, enable either feature, or clear the local cache. Both answers start hidden after a reload.

Only explicit generation sends study text to Groq. Translation sends the Japanese sentence, and explanation sends the sentence with the target word. The local development server holds the API key in memory and identifies the browser session with an opaque, HttpOnly cookie. Use **Remove key** to end that credential session, or stop the server to clear all credentials. The key is needed again after a server restart. Preferences and answers persist in the browser. Answers stay in a separate IndexedDB database excluded from backups, collection exports, and sync.

The Groq endpoint is available through the Vite development server on loopback. Keep the server bound to loopback for local testing. Static hosting and `pnpm preview` serve the existing application without a Groq endpoint.

## Static build

Serve the contents of `build/` at the root of a static web origin. The host must serve directory index files and preserve the query string when redirecting `/reader` to `/reader/`. To try the output on a plain HTTP server locally, run `python -m http.server 4175 --bind 127.0.0.1 --directory build` and open [the static build](http://127.0.0.1:4175/). The different port has its own browser library.

The [GitHub Actions workflow](.github/workflows/static-checks.yml) checks pull requests and pushes to `main`. After `pnpm build`, run `pnpm test:cloudflare` to verify routes, cache headers, reader links, and license notices with Wrangler's local runtime. A passing Actions run saves the static output as a downloadable artifact.

The [HTTPS acceptance preview](https://phase8-acceptance-ttsun.mazdiaz.workers.dev/) is hosted on Cloudflare Workers Static Assets. Use synthetic collections on this origin. See the [deployment guide](docs/deployment.md) for preview updates, Migaku acceptance and production approval.

Ttsun's original code is released under the [MIT License](LICENSE). Upstream licenses ship in [NOTICES.txt](static/NOTICES.txt). Keep personal vocabulary exports, backups, credentials and copyrighted source text out of the repository. Use synthetic fixtures for tests.

### Import directly from Jiten (experimental)
Use **Import from Jiten**, paste a media page URL or deck ID, find the title, choose its export options and import. Requests go directly to Jiten; vocabulary and example sentences are processed by the same local CSV importer. Imported Jiten data is attributed to [Jiten](https://jiten.moe/) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). No original media, account credentials, remote cover downloads or automatic catalogue downloads. See [Jiten API rules](https://jiten.moe/guides/api-and-scraping). Jiten's published browser allowlist permits localhost but may reject other origins (including deployed Ttsun). For development use `http://localhost:5173/` rather than `127.0.0.1` (separate browser storage). If blocked, use Jiten's manual CSV download. Live cross-origin acceptance has not been verified.

The Jiten import dialog also supports **Search titles** (Japanese, romaji or English), optional media-type filtering, and paged results. Select one title, then choose import options. Use **Paste URL** for specific child decks not listed in the top-level catalogue. Search and imports remain explicit user actions.

For titles with child decks, choose **Whole title** or select up to ten volumes/episodes per import. Selected parts are saved as separate collections. Official Jiten CDN thumbnails are displayed where available; optional local cover saving uses the existing cover store. Cover failures fall back to generated covers. Cover art may have separate rights; use for personal study only.
