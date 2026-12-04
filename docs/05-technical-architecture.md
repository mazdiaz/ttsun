# Technical architecture — pending Phase 5

Working constraints: browser-based local-first application; static hosting preferred; no required account or server-side vocabulary database; client-side import; native HTML reader with stable page URLs and full-document navigation for changed batches. IndexedDB for collection data and positions, localStorage for small preferences are proposed, not final.

Framework, language/tooling, dependency choices, schema, routing, migrations, tests, deployment and license are undecided. Study Ttsu as a reference rather than automatically fork. Verify license obligations before copying code.

Critical prototype: local collection loading may occur after a document load. Test when Migaku detects text and whether manual parsing/refresh works before committing to a routing/rendering approach. Keep application code and user datasets separate; use synthetic fixtures, no credentials or original exports in Git.
