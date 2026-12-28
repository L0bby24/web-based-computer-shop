const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const whole = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });

export const peso = (centavos: number) => (centavos % 100 ? pesos : whole).format(centavos / 100);
/** Turns typed pesos into centavos. Empty or invalid input becomes NaN. */
export const centavos = (typed: number | string | null | undefined) =>
	typed === '' || typed === null || typed === undefined ? NaN : Math.round(Number(typed) * 100);
export const time = (ms: number) => new Date(ms).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
export const day = (ms: number) => new Date(ms).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
export const date = (ms: number) => new Date(ms).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
/** 450 becomes "7 hr 30 min". */
export function duration(minutes: number) {
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return [hours && `${hours} hr`, (rest || !hours) && `${rest} min`].filter(Boolean).join(' ');
}
export function clock(ms: number) {
	const s = Math.max(0, Math.ceil(ms / 1000));
	const two = (n: number) => String(n).padStart(2, '0');
	return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
