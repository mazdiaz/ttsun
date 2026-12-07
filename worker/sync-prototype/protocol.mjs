// Synthetic-only protocol. No arbitrary title, CSV, blob, credentials or IDs.
export const LOCAL = 'http://localhost:5173';
export const HOST = 'https://sync-prototype-ttsun.mazdiaz.workers.dev';
export const PATH = '/api/sync-prototype/sample';
export const FIXTURE = 'sample-v1';
export const MAX_OPERATIONS = 32;
export const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
export function validWrite(v) {
	return !!v && typeof v === 'object' && !Array.isArray(v) &&
		Object.keys(v).length === 3 && Object.hasOwn(v,'revision') &&
		Number.isSafeInteger(v.revision) && v.revision >= 0 && v.revision <= MAX_OPERATIONS &&
		Object.hasOwn(v,'operationId') && validId(v.operationId) && v.fixture === FIXTURE;
}
export function validMessage(event, source, origin, nonce, type) {
	const v = event.data;
	return !!source && event.source === source && event.origin === origin &&
		!!v && typeof v === 'object' && !Array.isArray(v) &&
		v.version === 1 && v.nonce === nonce && v.type === type;
}
