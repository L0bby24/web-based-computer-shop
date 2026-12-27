// Turns a PIN into a hash that cannot be read back, so the PIN itself is never stored.
export type Pin = { salt: string; hash: string };

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

async function hashOf(pin: string, salt: string) {
	const text = new TextEncoder();
	const key = await crypto.subtle.importKey('raw', text.encode(pin), 'PBKDF2', false, ['deriveBits']);
	const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: 100_000 }, key, 256);
	return hex(new Uint8Array(bits));
}

export const goodPin = (pin: string) => /^\d{4,6}$/.test(pin);

export async function makePin(pin: string): Promise<Pin> {
	const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
	return { salt, hash: await hashOf(pin, salt) };
}

export const checkPin = async (pin: string, saved: Pin) => (await hashOf(pin, saved.salt)) === saved.hash;
