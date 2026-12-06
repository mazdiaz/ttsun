# Phase 13.8b · Library and series

This candidate implements Library Option C on the 13.8a foundations from main `5153a4a` (PR #31). It adds a unified Import menu, grouped and flat views, and a series page with its own volume search and natural source order. The shelf keeps its saved sort, grouping and grid/list preferences. The series header uses the same representative cover as its shelf card.

Selection follows collection IDs across both searches and views. A series checkbox shows mixed state when some members are selected and acts only on members matching the current shelf search. The confirmation lists the exact titles and focuses Cancel. It uses the existing atomic deletion across the six associated stores. Existing CSV drag and drop, Jiten, collection management and saved cover paths are exercised by the tests.

## Rendered comparison

The Figma connector supplied the approved Option C frames, series states, mobile mixed-selection supplement and Library list supplement. Captures use the production static build at 1440 × 900 and 390 × 844 CSS pixels. The fixture imports four synthetic CSVs and two synthetic series through the mocked Jiten workflow.

| State | Capture | Approved Figma reference |
| --- | --- | --- |
| Shelf | [Grid](library/shelf-grid.png) · [List](library/shelf-list.png) · [Empty](library/empty.png) | [Desktop](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-905) · [List supplement](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=72-1581) |
| Menus | [Group](library/grouping-menu.png) · [Import](library/import-menu.png) | [Group](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-1051) · [Import](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-1205) |
| Selection and deletion | [Shelf](library/shelf-selection.png) · [Confirmation](library/delete-confirmation.png) | [Selection](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-1356) · [Confirmation](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-1537) |
| Series | [Grid](library/series-grid.png) · [List](library/series-list.png) · [Selection](library/series-selection.png) | [Grid](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=39-1530) · [List](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=39-1643) · [Selection](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=39-1760) |
| Mobile | [Shelf](library/mobile-shelf.png) · [Mixed series selection](library/mobile-selection.png) · [Long Japanese title](library/mobile-series-title.png) | [Shelf](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=35-1733) · [Mixed selection](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=72-1550) · [Long title](https://www.figma.com/design/bN0KcQh7p31vlsM481clmH?node-id=39-2014) |

Production uses the existing icons, generated cover palettes and native fonts from the design foundations. Shelf titles wrap fully, while cover text remains constrained to the artwork. Counts say “collections” because a series can contain episodes or a whole-title import in addition to numbered volumes. The existing “Last imported” default and all saved sort values are retained. Menus may open upward on short views or at zoom, and the deletion dialog keeps the visible keyboard focus ring. The mobile toolbar follows the Figma placement, with keyboard traversal following the shared control order across both rows. Collection management, storage and compatibility fixtures remain available.

Repeat the captures after running `pnpm build` and starting `pnpm preview --host 127.0.0.1 --port 4174`.

```sh
node docs/phase-13-review/capture-library.mjs http://127.0.0.1:4174
```

## Verification

- Frozen install, Svelte and TypeScript checks with zero diagnostics, and production build passed on Node 24.16.0 and pnpm 11.25.0.
- Chromium 149.0.7827.55 passed **95 application tests**, including the new import-menu and short-viewport regressions. The suite covers the 320, 390, 768, 1024, 1440 and 1920 CSS-pixel widths, exact series labels, stored preferences, selected IDs across filters, atomic delete and cancel, and focus return to volume search after deleting a volume.
- A separate Chromium browser zoom check at **200%** (712 × 402 CSS pixels) exercised both menus, list view, selection and confirmation with no horizontal overflow.
- A same-origin swap from the pre-Phase 13 application to the candidate retained a synthetic collection, decoded cover, flat and list preferences, saved reader position and bookmark.
- All four Wrangler-local asset tests and the Wrangler 4.171.0 deployment dry run passed.

The local checked candidate is build `1796540278866`. Uncompressed static output is 424,557 bytes, up 12,842 bytes from 13.8a. This stage did not repeat the reader timing benchmark. Jiten remains in its existing dialog until 13.8c. Live Jiten, Migaku and hosted acceptance are pending. No hosted deployment was run.
