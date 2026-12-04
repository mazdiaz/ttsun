# Ttsun

A fast, lightweight, local-first Japanese vocabulary and sentence mining reader inspired by [Ttsu Ebook Reader](https://reader.ttsu.app/), designed for [Jiten](https://jiten.moe/) vocabulary exports and the [Migaku](https://migaku.com/) browser extension.

## Goal

Turn exported vocabulary datasets into clean, customizable Japanese reading pages so learners can quickly identify unfamiliar words and mine them with Migaku.

**Workflow:** Jiten CSV → Ttsun local library → sentence or vocabulary reader → Migaku parsing and flashcards.

Ttsun is a separate project, not a replacement for Jiten or Migaku. It does not need its own dictionary, tokenizer, known-word tracker, AI sentence generator or flashcard engine.

## Project status

Phase 6.4 adds local collection management and storage recovery. Choose or drop a Jiten CSV on the library page, then open the collection in Sentences or Vocabulary. Use **Manage** to rename a collection, change its custom cover, or delete it with confirmation. The library also retains the synthetic fixtures used for the Brave Migaku Full Power check. See [development progress](docs/development-progress.md) for verification results and scope.

## Documentation

- [Project vision](docs/01-project-vision.md)
- [Application design](docs/02-application-design.md)
- [Functional requirements](docs/03-functional-requirements.md)
- [UI/UX design](docs/04-ui-ux-design.md)
- [Technical architecture](docs/05-technical-architecture.md)
- [Decision log](docs/decision-log.md)
- [Roadmap](docs/roadmap.md)
- [Backlog](docs/backlog.md)
- [Development progress](docs/development-progress.md)

## Initial scope

CSV import, flat persistent local library, horizontal sentence and vocabulary modes, original CSV order, cleaned and deduplicated sentences, configurable batches, automatic independent reading positions, and reader appearance settings. Ttsu is the behavioral and visual reference, not a commitment to fork its source. The V1 design is desktop-first with responsive mobile/tablet layouts, generated and optional custom covers, hidden-by-default reader controls and an on-demand settings side panel.

The current importer accepts UTF-8 comma-separated files with a `Word` header and optional `ExampleSentence` header. Identical files can reopen the saved collection or create an independent copy. The prototype caps an import at 10 MiB, 50,000 records plus the header, and 500,000 fields. Use localhost or HTTPS. Collections stay in the browser profile and origin where they were imported. **Browser storage** shows estimated usage and offers a request for persistent storage. Keep the original exports if you need to reimport them.

## Development notes

Use Node.js 24 LTS and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev --host 127.0.0.1 --port 5173 --strictPort
```

Open [the development server](http://127.0.0.1:5173/). Use `pnpm check` for Svelte and TypeScript diagnostics, `pnpm build` to generate `build/`, and `pnpm preview` to preview production output. Install the test browser with `pnpm exec playwright install chromium` and run `pnpm test` to build and exercise the production preview.

Hosting provider, canonical domain and software license remain open. Keep personal vocabulary exports, backups, credentials and copyrighted source text out of the repository. Use synthetic fixtures for tests. Ttsun is an independent companion project.
