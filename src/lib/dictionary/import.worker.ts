/// <reference lib="webworker" />

import { saveDictionary } from './database';
import { parseDictionaryFile, type DictionaryInfo } from './parser';

export type DictionaryWorkerRequest = { type: 'import'; file: File };
export type DictionaryWorkerResponse =
	| { type: 'status'; message: string }
	| { type: 'done'; info: DictionaryInfo }
	| { type: 'error'; message: string };

const worker = self as DedicatedWorkerGlobalScope;
const MAX_FILE_BYTES = 160 * 1024 * 1024;

function reply(message: DictionaryWorkerResponse) {
	worker.postMessage(message);
}

worker.onmessage = async ({ data }: MessageEvent<DictionaryWorkerRequest>) => {
	try {
		if (data.type !== 'import') return;
		if (data.file.size === 0) throw new Error('The dictionary file is empty.');
		if (data.file.size > MAX_FILE_BYTES) throw new Error('Choose a dictionary file of 160 MiB or smaller.');
		reply({ type: 'status', message: 'Reading dictionary file…' });
		const bytes = await data.file.arrayBuffer();
		const parsed = await parseDictionaryFile(bytes, data.file.name, (message) => {
			reply({ type: 'status', message });
		});
		reply({ type: 'status', message: `Saving ${parsed.info.termCount.toLocaleString()} terms…` });
		await saveDictionary(parsed.info, parsed.terms, (saved, total) => {
			reply({ type: 'status', message: `Saving ${saved.toLocaleString()} / ${total.toLocaleString()} terms…` });
		});
		reply({ type: 'done', info: parsed.info });
	} catch (error) {
		const message =
			error instanceof DOMException && error.name === 'QuotaExceededError'
				? 'Browser storage is full. Try a smaller dictionary or free space.'
				: error instanceof Error
					? error.message
					: 'The dictionary could not be imported.';
		reply({ type: 'error', message });
	}
};
