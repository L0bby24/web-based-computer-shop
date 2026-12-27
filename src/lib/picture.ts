import { ShopError } from './shop';

const LONGEST = 1400;

/** Shrinks a photo so receipts stay readable without filling the browser's storage. */
export async function shrink(file: File): Promise<Blob> {
	const image = await createImageBitmap(file).catch(() => {
		throw new ShopError('That picture could not be opened. Use a JPG or PNG.');
	});
	const scale = Math.min(1, LONGEST / Math.max(image.width, image.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(image.width * scale));
	canvas.height = Math.max(1, Math.round(image.height * scale));
	const pen = canvas.getContext('2d')!;
	pen.fillStyle = '#fff';
	pen.fillRect(0, 0, canvas.width, canvas.height);
	pen.drawImage(image, 0, 0, canvas.width, canvas.height);
	image.close();
	return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new ShopError('That picture could not be saved.'))), 'image/jpeg', 0.85));
}
