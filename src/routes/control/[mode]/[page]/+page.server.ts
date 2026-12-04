import { error } from '@sveltejs/kit';
import { BATCH_SIZE, FIXTURES, MODES, PAGE_COUNT, isMode, isPage } from '$lib/prototype/fixtures';
import type { EntryGenerator, PageServerLoad } from './$types';

export const csr = false;

export const entries: EntryGenerator = () => MODES.flatMap((mode) =>
	Array.from({ length: PAGE_COUNT }, (_, index) => ({ mode, page: String(index + 1) }))
);

export const load: PageServerLoad = ({ params }) => {
	const { mode } = params;
	const page = Number(params.page);
	if (!isMode(mode) || !isPage(page)) error(404, 'Control batch not found.');
	const start = (page - 1) * BATCH_SIZE;
	return { mode, page, start, texts: FIXTURES[mode].slice(start, start + BATCH_SIZE) };
};
