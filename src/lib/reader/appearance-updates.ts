import { saveReaderPreferences, type Appearance } from './preferences';

/** Paint at most once per frame and write the final patch on commit or after a pause. */
export function scheduleAppearance(paint: (patch: Partial<Appearance>) => void, saved: (success: boolean) => void) {
	let toPaint: Partial<Appearance> | undefined;
	let toSave: Partial<Appearance> | undefined;
	let frame: number | undefined;
	let timer: number | undefined;

	function render() {
		if (frame !== undefined) cancelAnimationFrame(frame);
		frame = undefined;
		if (!toPaint) return;
		const patch = toPaint;
		toPaint = undefined;
		paint(patch);
	}

	function flush() {
		render();
		clearTimeout(timer);
		timer = undefined;
		if (!toSave) return;
		const patch = toSave;
		toSave = undefined;
		try {
			saveReaderPreferences(patch);
		} catch {
			// Keep unsaved fields so the next edit retries the complete appearance.
			toSave = patch;
			saved(false);
			return;
		}
		saved(true);
	}

	function update(patch: Partial<Appearance>) {
		toPaint = { ...toPaint, ...patch };
		toSave = { ...toSave, ...patch };
		frame ??= requestAnimationFrame(render);
		clearTimeout(timer);
		timer = window.setTimeout(flush, 180);
	}

	function discard() {
		if (frame !== undefined) cancelAnimationFrame(frame);
		clearTimeout(timer);
		frame = timer = undefined;
		toPaint = toSave = undefined;
	}

	return { update, flush, discard };
}
