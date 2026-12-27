// What the shop earns from, with the label and icon used for each on every screen.
import Cookie from '@lucide/svelte/icons/cookie';
import CupSoda from '@lucide/svelte/icons/cup-soda';
import Monitor from '@lucide/svelte/icons/monitor';
import Printer from '@lucide/svelte/icons/printer';

export const COUNTER_KINDS = [
	{ kind: 'snack', label: 'Snacks', phrase: 'from snacks', Icon: Cookie },
	{ kind: 'drink', label: 'Drinks', phrase: 'from drinks', Icon: CupSoda },
	{ kind: 'printing', label: 'Printing and services', phrase: 'from printing and services', Icon: Printer }
] as const;

export const KINDS = [{ kind: 'rent', label: 'PC rent', phrase: 'from PC rent', Icon: Monitor }, ...COUNTER_KINDS] as const;
