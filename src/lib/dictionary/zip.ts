const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;

export interface ZipEntry {
	name: string;
	method: number;
	compressedSize: number;
	uncompressedSize: number;
	localHeaderOffset: number;
}

const decoder = new TextDecoder('utf-8');

function findEndOfCentralDirectory(view: DataView): number {
	const minOffset = Math.max(0, view.byteLength - 65557);
	for (let offset = view.byteLength - 22; offset >= minOffset; offset--) {
		if (view.getUint32(offset, true) === EOCD_SIGNATURE) return offset;
	}
	throw new Error('This file is not a valid ZIP dictionary archive.');
}

export function listZipEntries(buffer: ArrayBuffer): ZipEntry[] {
	if (buffer.byteLength < 22) throw new Error('This file is not a valid ZIP dictionary archive.');
	const view = new DataView(buffer);
	const eocd = findEndOfCentralDirectory(view);
	const entryCount = view.getUint16(eocd + 10, true);
	const cdSize = view.getUint32(eocd + 12, true);
	const cdOffset = view.getUint32(eocd + 16, true);
	if (cdOffset + cdSize > view.byteLength) {
		throw new Error('The ZIP dictionary archive appears truncated or corrupted.');
	}

	const entries: ZipEntry[] = [];
	let offset = cdOffset;
	let totalUncompressed = 0;

	for (let i = 0; i < entryCount; i++) {
		if (offset + 46 > view.byteLength || view.getUint32(offset, true) !== CD_SIGNATURE) {
			throw new Error('The ZIP dictionary directory is invalid.');
		}
		const method = view.getUint16(offset + 10, true);
		const compressedSize = view.getUint32(offset + 20, true);
		const uncompressedSize = view.getUint32(offset + 24, true);
		const nameLength = view.getUint16(offset + 28, true);
		const extraLength = view.getUint16(offset + 30, true);
		const commentLength = view.getUint16(offset + 32, true);
		const localHeaderOffset = view.getUint32(offset + 42, true);
		const nameStart = offset + 46;
		if (nameStart + nameLength > view.byteLength) {
			throw new Error('The ZIP dictionary directory is invalid.');
		}
		const name = decoder.decode(new Uint8Array(buffer, nameStart, nameLength));
		totalUncompressed += uncompressedSize;
		if (totalUncompressed > MAX_TOTAL_BYTES) {
			throw new Error('This dictionary expands past the 256 MiB browser limit.');
		}
		entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
		offset = nameStart + nameLength + extraLength + commentLength;
	}
	return entries;
}

export async function readZipEntryText(buffer: ArrayBuffer, entry: ZipEntry): Promise<string> {
	const view = new DataView(buffer);
	const local = entry.localHeaderOffset;
	if (local + 30 > view.byteLength || view.getUint32(local, true) !== LOCAL_SIGNATURE) {
		throw new Error(`Could not read "${entry.name}" from the ZIP archive.`);
	}
	const nameLength = view.getUint16(local + 26, true);
	const extraLength = view.getUint16(local + 28, true);
	const dataStart = local + 30 + nameLength + extraLength;
	const dataEnd = dataStart + entry.compressedSize;
	if (dataEnd > view.byteLength) {
		throw new Error(`"${entry.name}" is truncated inside the ZIP archive.`);
	}
	const slice = new Uint8Array(buffer, dataStart, entry.compressedSize);

	if (entry.method === 0) {
		return decoder.decode(slice);
	}
	if (entry.method === 8) {
		if (typeof DecompressionStream === 'undefined') {
			throw new Error('This browser cannot decompress ZIP files. Import an uncompressed JSON dictionary instead.');
		}
		const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
		const decompressed = await new Response(stream).arrayBuffer();
		if (decompressed.byteLength > MAX_TOTAL_BYTES) {
			throw new Error(`"${entry.name}" exceeds the 256 MiB browser limit.`);
		}
		return decoder.decode(decompressed);
	}
	throw new Error(`Unsupported ZIP compression method (${entry.method}) for "${entry.name}".`);
}
