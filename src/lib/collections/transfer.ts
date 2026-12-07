import { exportBackup, readBackup, restoreBackup, type Backup } from './backup';
export const TRANSFER_CHUNK_BYTES = 256 * 1024;
export const MAX_TRANSFER_BYTES = 16 * 1024 * 1024;
export interface TransferManifest { version: 1; id: string; bytes: number; hashes: string[]; }
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const hash = async (bytes: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
function verifyManifest(m: TransferManifest) {
	if (!m || m.version !== 1 || !uuid(m.id) || !Number.isSafeInteger(m.bytes) || m.bytes < 1 ||
		m.bytes > MAX_TRANSFER_BYTES || !Array.isArray(m.hashes) || m.hashes.length !== Math.ceil(m.bytes / TRANSFER_CHUNK_BYTES) ||
		!m.hashes.every(h => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h))) throw new Error('Invalid collection transfer manifest.');
}
export async function prepareCollectionTransfer(id: string) {
	if (!uuid(id)) throw new Error('Invalid collection ID.');
	const blob = await exportBackup(id);
	if (blob.size > MAX_TRANSFER_BYTES) throw new Error('This collection exceeds the 16 MiB transfer limit.');
	const hashes: string[] = [];
	for (let start = 0; start < blob.size; start += TRANSFER_CHUNK_BYTES) {
		hashes.push(await hash(await blob.slice(start, start + TRANSFER_CHUNK_BYTES).arrayBuffer()));
	}
	const manifest: TransferManifest = { version: 1, id, bytes: blob.size, hashes };
	return { manifest, chunk: async (index: number) => {
		if (!Number.isSafeInteger(index) || index < 0 || index >= hashes.length) throw new Error('Invalid chunk index.');
		return blob.slice(index * TRANSFER_CHUNK_BYTES, (index + 1) * TRANSFER_CHUNK_BYTES).arrayBuffer();
	} };
}
/** Verify each chunk and the full backup before exposing a restore action.
 * Callers must obtain explicit confirmation before invoking restore. */
export async function readCollectionTransfer(manifest: TransferManifest, readChunk: (index: number) => Promise<ArrayBuffer>): Promise<Backup> {
	verifyManifest(manifest);
	const chunks: ArrayBuffer[] = [];
	for (let i = 0; i < manifest.hashes.length; i++) {
		const chunk = await readChunk(i);
		if (!(chunk instanceof ArrayBuffer) || chunk.byteLength !== Math.min(TRANSFER_CHUNK_BYTES, manifest.bytes - i * TRANSFER_CHUNK_BYTES) ||
			await hash(chunk) !== manifest.hashes[i]) throw new Error('Collection transfer is incomplete or corrupted.');
		chunks.push(chunk);
	}
	const data = await readBackup(new File(chunks, 'collection.json', { type: 'application/json' }));
	if (data.collections.length !== 1 || data.collections[0].id !== manifest.id || data.positions.length ||
		data.collections[0].bookmarks !== undefined || data.collections[0].studyPosition !== undefined ||
		data.collections[0].lastOpenedAt !== undefined || data.collections[0].lastActivityAt !== undefined) throw new Error('Invalid content-only transfer.');
	return data;
}
export async function restoreCollectionTransfer(data: Backup, allowIndependentCopy = false) {
	if (data.collections.length !== 1) throw new Error('Choose one collection.');
	const result = await restoreBackup(data, false, true, allowIndependentCopy);
	if (result.restored) {
		try { const channel = new BroadcastChannel('ttsun-collections'); channel.postMessage('collections-changed'); channel.close(); } catch { /* Refresh manually. */ }
	}
	return result;
}
