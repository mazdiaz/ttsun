import { openDB, unwrap, type DBSchema } from 'idb';
import { BATCH_SIZE, FIXTURES, MODES, type Mode } from './fixtures';

interface Entry {
	mode: Mode;
	index: number;
	text: string;
}

interface PrototypeDatabase extends DBSchema {
	entries: { key: [Mode, number]; value: Entry };
	positions: { key: Mode; value: number };
}

export function openPrototypeDatabase() {
	return openDB<PrototypeDatabase>('ttsun-prototype', 2, {
		upgrade(database, oldVersion, _newVersion, transaction) {
			if (oldVersion === 1) {
				// Preserve the entry index and saved positions when replacing the old markup sample.
				const index = 32;
				unwrap(transaction.objectStore('entries')).put({ mode: 'sentence', index, text: FIXTURES.sentence[index] });
				return;
			}

			const entries = unwrap(database.createObjectStore('entries', { keyPath: ['mode', 'index'] }));
			database.createObjectStore('positions');
			for (const mode of MODES) {
				FIXTURES[mode].forEach((text, index) => entries.add({ mode, index, text }));
			}
		},
		blocking(_currentVersion, _nextVersion, event) {
			(event.target as IDBDatabase).close();
		}
	});
}

export type Database = Awaited<ReturnType<typeof openPrototypeDatabase>>;

export function readBatch(database: Database, mode: Mode, page: number) {
	const start = (page - 1) * BATCH_SIZE;
	return database.getAll('entries', IDBKeyRange.bound([mode, start], [mode, start + BATCH_SIZE], false, true));
}
