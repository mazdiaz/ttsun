import { matchOffsets, normalize } from './search';

const NAME = 'ttsun-search-match';

/** Paint only ranges, not DOM wrappers. If an extension changes the surface
 * text in an unexpected way, retain the entry marker rather than guess. */
export function markSearchEntry(entry: HTMLParagraphElement, original: string, query: string) {
	entry.dataset.searchTarget = 'true';
	const supported = typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && !!CSS.highlights;
	let frame: number | undefined;
	function paint() {
		frame = undefined;
		if (!supported) return;
		CSS.highlights.delete(NAME);
		if (!entry.isConnected) return;
		const nodes: { node: Text; start: number; end: number }[] = [];
		let text = '';
		const walker = document.createTreeWalker(entry, NodeFilter.SHOW_TEXT, {
			acceptNode(node) {
				const parent = node.parentElement;
				return parent?.closest('rt, rp, script, style, [aria-hidden="true"]')
					? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
			}
		});
		while (walker.nextNode()) {
			const node = walker.currentNode as Text;
			const start = text.length;
			text += node.data;
			nodes.push({ node, start, end: text.length });
		}
		if (normalize(text) !== normalize(original)) return;
		const ranges: Range[] = [];
		for (const hit of matchOffsets(text, query)) {
			for (const part of nodes) {
				if (part.end <= hit.start || part.start >= hit.end) continue;
				const range = new Range();
				range.setStart(part.node, Math.max(0, hit.start - part.start));
				range.setEnd(part.node, Math.min(part.node.length, hit.end - part.start));
				ranges.push(range);
			}
		}
		if (ranges.length) CSS.highlights.set(NAME, new Highlight(...ranges));
	}
	paint();
	const observer = supported ? new MutationObserver(() => {
		frame ??= requestAnimationFrame(paint);
	}) : undefined;
	observer?.observe(entry, { childList: true, characterData: true, subtree: true });
	return () => {
		observer?.disconnect();
		if (frame !== undefined) cancelAnimationFrame(frame);
		if (supported) CSS.highlights.delete(NAME);
		delete entry.dataset.searchTarget;
	};
}
