/// <reference lib="webworker" />

import { parseJitenCsv } from './csv';
import type { ImportRequest, ImportResult } from './protocol';

const worker = self as DedicatedWorkerGlobalScope;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
let bytes: ArrayBuffer | undefined;

function reply(message: ImportResult) {
	worker.postMessage(message);
}

worker.onmessage = async ({ data }: MessageEvent<ImportRequest>) => {
	try {
		if (data.type === 'check') {
			if (data.file.size === 0) throw new Error('The file is empty. Choose a Jiten CSV.');
			if (data.file.size > MAX_FILE_BYTES) throw new Error('Choose a CSV of 10 MiB or smaller.');
			if (!crypto.subtle) throw new Error('Open Ttsun on localhost or HTTPS to import a CSV.');
			bytes = await data.file.arrayBuffer();
			const digest = await crypto.subtle.digest('SHA-256', bytes);
			const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
			reply({ type: 'checked', fingerprint });
		} else if (bytes) {
			const result = parseJitenCsv(bytes);
			bytes = undefined;
			reply({ type: 'parsed', data: result });
		}
	} catch (error) {
		reply({ type: 'error', message: error instanceof Error ? error.message : 'The CSV could not be read.' });
	}
};
