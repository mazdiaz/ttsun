import type { CoverImage } from './database';

export async function prepareCover(file: File): Promise<CoverImage> {
	if (file.size > 10 * 1024 * 1024) throw new Error('Choose a cover image of 10 MiB or smaller.');
	const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
	const format = String.fromCharCode(...signature);
	const supported = format.startsWith('\x89PNG\r\n\x1a\n') ||
		format.startsWith('\xff\xd8\xff') || (format.startsWith('RIFF') && format.slice(8) === 'WEBP');
	if (!supported) throw new Error('Choose a valid PNG, JPEG, or WebP image.');

	let image: ImageBitmap;
	try {
		image = await createImageBitmap(file);
	} catch {
		throw new Error('Choose a valid PNG, JPEG, or WebP image.');
	}
	try {
		const scale = Math.min(1, 320 / image.width, 480 / image.height);
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(image.width * scale));
		canvas.height = Math.max(1, Math.round(image.height * scale));
		const context = canvas.getContext('2d');
		if (!context) throw new Error('The browser could not resize this cover.');
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob((result) => {
				if (result) resolve(result);
				else reject(new Error('The browser could not encode this cover.'));
			}, 'image/webp', 0.85);
		});
		return { blob, width: canvas.width, height: canvas.height };
	} finally {
		image.close();
	}
}
