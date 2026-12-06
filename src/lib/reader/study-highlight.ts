import { sentenceParts } from '$lib/collections/study';

export type StudyHighlightStyle = 'background' | 'underline';
export const STUDY_HIGHLIGHT_NAME = 'ttsun-study-target';
type Example = { sentence: string; word: string };

/** Own only the initial plain text, not the extension's subsequent DOM.
 * Map the CSV's explicit target offsets back to actual visible surface text.
 * Refuse to paint when the surface no longer matches the original sentence. */
export function studyExample(node: HTMLParagraphElement, example: Example) {
	const supported = typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && !!CSS.highlights;
	let ranges: Range[] = [];
	let plain = '';
	let targets: {start:number;end:number}[] = [];
	let frame: number | undefined;
	let current: Example | undefined;
	function clear() {
		if (!supported) return;
		const highlight = CSS.highlights.get(STUDY_HIGHLIGHT_NAME);
		for (const range of ranges) highlight?.delete(range);
		ranges = [];
		if (highlight?.size === 0) CSS.highlights.delete(STUDY_HIGHLIGHT_NAME);
	}
	function paint() {
		frame = undefined;
		clear();
		if (!supported || !targets.length || !node.isConnected) return;
		const parts: {node:Text;start:number;end:number}[] = [];
		let surface = '';
		const walker = document.createTreeWalker(node,NodeFilter.SHOW_TEXT,{
			acceptNode(text) {
				return text.parentElement?.closest('rt, rp, script, style, [aria-hidden="true"], [hidden]')
					? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
			}
		});
		while (walker.nextNode()) {
			const text = walker.currentNode as Text;
			const start = surface.length;
			surface += text.data;
			parts.push({node:text,start,end:surface.length});
		}
		// Do not search for the first matching word: Jiten may explicitly mark
		// a later occurrence or an inflected form. Original offsets matter.
		if (surface !== plain) return;
		for (const target of targets) {
			for (const part of parts) {
				if (part.end <= target.start || part.start >= target.end) continue;
				const range = document.createRange();
				range.setStart(part.node,Math.max(0,target.start-part.start));
				range.setEnd(part.node,Math.min(part.node.length,target.end-part.start));
				ranges.push(range);
			}
		}
		if (ranges.length) {
			let highlight = CSS.highlights.get(STUDY_HIGHLIGHT_NAME);
			if (!highlight) {
				highlight = new Highlight();
				CSS.highlights.set(STUDY_HIGHLIGHT_NAME,highlight);
			}
			for (const range of ranges) highlight.add(range);
		}
	}
	function schedule() {
		if (supported) frame ??= requestAnimationFrame(paint);
	}
	function update(value: Example) {
		if (current?.sentence === value.sentence && current.word === value.word) return;
		current = {sentence:value.sentence,word:value.word};
		clear();
		plain = ''; targets = [];
		for (const part of sentenceParts(value.sentence,value.word)) {
			const start = plain.length;
			plain += part.text;
			if (part.marked && part.text) targets.push({start,end:plain.length});
		}
		node.textContent = plain;
		schedule();
	}
	update(example);
	const observer = supported ? new MutationObserver(schedule) : undefined;
	observer?.observe(node,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['aria-hidden','hidden']});
	return {update,destroy() {
		observer?.disconnect();
		if (frame !== undefined) cancelAnimationFrame(frame);
		clear();
	}};
}
