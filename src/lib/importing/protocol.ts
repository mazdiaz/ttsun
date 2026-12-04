import type { ParsedImport } from './csv';

export type ImportRequest = { type: 'check'; file: File } | { type: 'parse' };

export type ImportResult =
	| { type: 'checked'; fingerprint: string }
	| { type: 'parsed'; data: ParsedImport }
	| { type: 'error'; message: string };
