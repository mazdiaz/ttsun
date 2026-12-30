import { commitImport, findDuplicate, storageError, type Collection, type CollectionsDatabase, type CoverImage, type JitenSeries } from '$lib/collections/database';
import { isTxtFile, type ParsedImport } from './csv';
import type { ImportRequest, ImportResult } from './protocol';

type Phase = 'checking' | 'processing' | 'duplicate' | 'saving';
export type CsvImportFile = { file: File; deckId?: number; cover?: CoverImage; isVolumeCover?: boolean; coverWarning?: string; series?: JitenSeries; mediaType?: number };
export type CsvOutcome =
	| { state: 'imported'; collection: Collection; message?: string }
	| { state: 'skipped' | 'failed' | 'cancelled'; message: string };

interface Job {
	worker: Worker;
	database: CollectionsDatabase;
	input: CsvImportFile;
	fingerprint?: string;
	parsed?: ParsedImport;
	allowCopy: boolean;
}

export function createCsvImport(
	getDatabase: () => CollectionsDatabase | undefined,
	onSaved: (collection: Collection) => void,
	onOutcome: (index: number, outcome: CsvOutcome) => void = () => {}
) {
	let job: Job | undefined;
	let files: CsvImportFile[] = [];
	let index = $state(0);
	let phase = $state<Phase>();
	let duplicate = $state<Collection>();
	let notice = $state('');
	let error = $state('');
	let bulkErrors = $state<string[]>([]);
	let bulkTotal = $state(0);
	let activeFilename = $state('');
	let stopping = $state(false);
	let imported = 0;
	let skipped = 0;
	let warnings: string[] = [];

	function finishJob() {
		job?.worker.terminate();
		job = undefined;
		duplicate = undefined;
		phase = undefined;
	}

	function finishBatch() {
		files = [];
		index = bulkTotal = 0;
		activeFilename = '';
		stopping = false;
	}

	function cancelRemaining(from: number) {
		for (let i = from; i < files.length; i++) onOutcome(i, { state: 'cancelled', message: 'Not saved.' });
		notice = bulkTotal ? `Import cancelled. ${imported} collection(s) already saved.` : 'Import cancelled.';
		finishBatch();
	}

	function advance() {
		if (stopping) {
			cancelRemaining(index + 1);
		} else if (++index < files.length) {
			start(files[index]);
		} else {
			if (bulkTotal) {
				const allCsv = files.every(item => !isTxtFile(item.file));
				notice = `Imported ${imported} of ${bulkTotal} ${allCsv ? 'CSV files' : 'files'}.` +
					(skipped ? ` ${skipped} skipped.` : '') +
					(bulkErrors.length ? ` ${bulkErrors.length} failed.` : '') +
					(warnings.length ? ' ' + warnings.join(' ') : '');
			}
			finishBatch();
		}
	}

	function fail(message: string) {
		finishJob();
		if (bulkTotal) bulkErrors = [...bulkErrors, `${activeFilename}: ${message}`];
		else error = message;
		onOutcome(index, { state: 'failed', message });
		advance();
	}

	function showDuplicate(collection: Collection) {
		phase = 'duplicate';
		duplicate = collection;
	}

	function requestParse(current: Job) {
		phase = 'processing';
		duplicate = undefined;
		current.worker.postMessage({ type: 'parse' } satisfies ImportRequest);
	}

	async function save(current: Job) {
		if (!current.parsed || !current.fingerprint || job !== current) return;
		phase = 'saving';
		duplicate = undefined;
		const { file, deckId, cover, isVolumeCover, coverWarning, series, mediaType } = current.input;
		const data = current.parsed;
		let saved: Awaited<ReturnType<typeof commitImport>>;
		try {
			saved = await commitImport(current.database, data, file.name, current.fingerprint, current.allowCopy, deckId, cover, series, isVolumeCover, mediaType);
		} catch (cause) {
			if (job === current) fail(storageError(cause, 'Could not save the collection to browser storage. Try the import again.'));
			return;
		}
		if (job !== current) return;
		if (saved.type === 'duplicate') {
			if (stopping) {
				finishJob();
				cancelRemaining(index);
			} else showDuplicate(saved.collection);
			return;
		}
		const markerWarning = data.unmatchedMarkers > 0
			? `Unmatched Jiten markers were kept in ${data.unmatchedMarkers} source record(s).`
			: '';
		const message = [coverWarning, markerWarning].filter(Boolean).join(' ');
		notice = `Imported ${saved.collection.title}.` + (message ? ' ' + message : '');
		if (coverWarning) warnings.push(coverWarning);
		if (markerWarning) warnings.push(`${file.name}: ${data.unmatchedMarkers} record(s) with unmatched markers.`);
		imported++;
		onOutcome(index, { state: 'imported', collection: saved.collection, message });
		onSaved(saved.collection);
		finishJob();
		advance();
	}

	function start(input: CsvImportFile) {
		const database = getDatabase();
		activeFilename = input.file.name;
		error = notice = '';
		if (!database) {
			fail('Could not open browser storage. Reload Ttsun and retry.');
			return;
		}
		let worker: Worker;
		try {
			worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });
		} catch {
			fail('The CSV worker could not start. Reload Ttsun and retry.');
			return;
		}
		const current: Job = { worker, database, input, allowCopy: false };
		job = current;
		phase = 'checking';
		worker.onerror = (event) => {
			event.preventDefault();
			if (job === current) fail('The CSV worker stopped. Try the import again.');
		};
		worker.onmessage = async ({ data }: MessageEvent<ImportResult>) => {
			if (job !== current) return;
			if (data.type === 'error') {
				fail(data.message);
			} else if (data.type === 'checked') {
				current.fingerprint = data.fingerprint;
				try {
					const existing = await findDuplicate(database, data.fingerprint);
					if (job !== current) return;
					if (existing) showDuplicate(existing);
					else requestParse(current);
				} catch {
					if (job === current) fail('Could not check existing collections in browser storage.');
				}
			} else {
				current.parsed = data.data;
				worker.terminate();
				await save(current);
			}
		};
		worker.postMessage({ type: 'check', file: input.file } satisfies ImportRequest);
	}

	return {
		get phase() { return phase; },
		get index() { return index; },
		get stopping() { return stopping; },
		get duplicate() { return duplicate; },
		get notice() { return notice; },
		get error() { return error; },
		get bulkErrors() { return bulkErrors; },
		get bulkTotal() { return bulkTotal; },
		get activeFilename() { return activeFilename; },
		begin(batch: CsvImportFile[]) {
			if (!getDatabase() || job || !batch.length) return;
			files = batch;
			index = imported = skipped = 0;
			bulkErrors = [];
			warnings = [];
			bulkTotal = files.length > 1 ? files.length : 0;
			start(files[0]);
		},
		continueImport(allowCopy: boolean) {
			if (!job || phase !== 'duplicate') return;
			job.allowCopy = allowCopy;
			if (job.parsed) void save(job);
			else requestParse(job);
		},
		skipDuplicate() {
			if (!job || phase !== 'duplicate') return;
			finishJob();
			skipped++;
			onOutcome(index, { state: 'skipped', message: 'Existing collection kept.' });
			advance();
		},
		async openExisting(): Promise<Collection | undefined> {
			const database = getDatabase();
			const current = job;
			if (!database || !current?.fingerprint || phase !== 'duplicate') return;
			try {
				const existing = await findDuplicate(database, current.fingerprint);
				if (job !== current || phase !== 'duplicate') return;
				if (!existing) duplicate = undefined;
				return existing;
			} catch (cause) {
				if (job === current) error = storageError(cause, 'Could not open the existing collection.');
			}
		},
		syncDuplicate(collections: Collection[]) {
			if (!job || phase !== 'duplicate') return;
			duplicate = collections.find(record => record.id === duplicate?.id) ??
				collections.find(record => record.fingerprint === job?.fingerprint);
		},
		cancel(afterSave = false) {
			if (!job) return;
			if (phase === 'saving') {
				if (afterSave) stopping = true;
				return;
			}
			finishJob();
			cancelRemaining(index);
		},
		disconnect() {
			if (job) {
				stopping = true;
				// A graceful close can allow the current write to commit.
				if (phase !== 'saving') fail('Browser storage closed before the remaining files could be saved.');
			}
		},
		dispose() {
			finishJob();
			finishBatch();
		}
	};
}
