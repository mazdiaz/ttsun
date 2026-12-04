# Ttsun

A fast, lightweight, local-first Japanese vocabulary and sentence mining reader inspired by [Ttsu Ebook Reader](https://reader.ttsu.app/), designed for [Jiten](https://jiten.moe/) vocabulary exports and the [Migaku](https://migaku.com/) browser extension.

## Goal

Turn exported vocabulary datasets into clean, customizable Japanese reading pages so learners can quickly identify unfamiliar words and mine them with Migaku.

**Workflow:** Jiten CSV → Ttsun local library → sentence or vocabulary reader → Migaku parsing and flashcards.

Ttsun is a separate project, not a replacement for Jiten or Migaku. It does not need its own dictionary, tokenizer, known-word tracker, AI sentence generator or flashcard engine.

## Project status

Planning only; no application code or compatibility tests yet. Vision, application design, functional requirements and UI/UX working specifications have been drafted. Technical architecture has a documented working baseline; hosting provider, canonical origin and license are still open. Next is a minimal Migaku compatibility proof of concept.

## Documentation

- [Project vision](docs/01-project-vision.md)
- [Application design](docs/02-application-design.md)
- [Functional requirements](docs/03-functional-requirements.md)
- [UI/UX design](docs/04-ui-ux-design.md)
- [Technical architecture](docs/05-technical-architecture.md)
- [Decision log](docs/decision-log.md)
- [Roadmap](docs/roadmap.md)
- [Backlog](docs/backlog.md)

## Initial scope

CSV import, flat persistent local library, horizontal sentence and vocabulary modes, original CSV order, cleaned and deduplicated sentences, configurable batches, automatic independent reading positions, and reader appearance settings. Ttsu is the behavioral and visual reference, not a commitment to fork its source. The V1 design is desktop-first with responsive mobile/tablet layouts, generated and optional custom covers, hidden-by-default reader controls and an on-demand settings side panel.

## Development notes

The selected foundation is Svelte 5, SvelteKit, TypeScript and Vite, with local-first IndexedDB. Supporting dependencies, hosting, canonical domain and software license remain to be finalized. Static deployment is preferred; no hosting account or deployment is configured. Proposed defaults and implementation choices are subject to real browser and Migaku testing. The repository must not contain personal vocabulary exports, backups, credentials or copyrighted source text. Use synthetic fixtures for automated tests. Ttsun is an independent companion project; no affiliation with the referenced products is implied.
