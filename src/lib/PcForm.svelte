<script lang="ts" module>
	import Cpu from '@lucide/svelte/icons/cpu';
	import Gpu from '@lucide/svelte/icons/gpu';
	import MemoryStick from '@lucide/svelte/icons/memory-stick';
	import Zap from '@lucide/svelte/icons/zap';

	export const PARTS = [
		{ key: 'cpu', label: 'Processor', Icon: Cpu },
		{ key: 'gpu', label: 'Graphics card', Icon: Gpu },
		{ key: 'ram', label: 'Memory', Icon: MemoryStick },
		{ key: 'psu', label: 'Power supply', Icon: Zap }
	] as const;
</script>

<script lang="ts">
	import { app, one } from './app.svelte';
	import { centavos, peso } from './format';
	import { addPc, changeSpecs, type Pc, type Specs } from './shop';

	let dialog: HTMLDialogElement;
	let editing = $state<Pc | null>(null);
	let specs = $state<Specs>({ cpu: '', gpu: '', ram: '', psu: '' });
	let cost = $state<number | null>(null);

	/** Opens the pop-up to edit a PC, or to add one. A new PC starts with the specs of the newest one. */
	export function open(pc?: Pc) {
		const from = pc ?? app.read((db) => one<Pc>(db, 'SELECT * FROM pcs ORDER BY id DESC LIMIT 1'));
		editing = pc ?? null;
		specs = { cpu: from?.cpu ?? '', gpu: from?.gpu ?? '', ram: from?.ram ?? '', psu: from?.psu ?? '' };
		cost = null;
		dialog.showModal();
	}
	function save(e: SubmitEvent) {
		e.preventDefault();
		const pc = editing;
		let name = '';
		const saved = pc
			? app.do((db) => changeSpecs(db, pc.id, specs), `${pc.name} is updated.`)
			: app.do((db, now) => (name = addPc(db, { ...specs, cost: centavos(cost) }, now)));
		if (!saved) return;
		if (name) app.say(`${name} is added and free to use.`);
		dialog.close();
	}
</script>

<dialog bind:this={dialog} class="modal">
	<div class="modal-box">
		<h2>{editing ? `Edit ${editing.name}` : 'Add a PC'}</h2>
		<form class="mt-4 grid gap-3" onsubmit={save}>
			<fieldset class="rounded-box border border-base-300 p-4 pt-2">
				<legend class="px-1 font-display text-xl font-extrabold">Specs</legend>
				<div class="grid gap-3 sm:grid-cols-2">
					{#each PARTS as { key, label, Icon } (key)}
						<label class="field"><span class="flex items-center gap-2"><Icon class="size-4" />{label}</span><input id="pc-{key}" class="input" required maxlength="40" bind:value={specs[key]} /></label>
					{/each}
				</div>
			</fieldset>
			{#if !editing}
				<label class="field">Cost in pesos<input id="pc-cost" class="input" type="number" min="1" step="0.01" required bind:value={cost} /></label>
			{/if}
			<button class="btn btn-secondary mt-2 w-full">{editing ? 'Save specs' : cost && cost > 0 ? `Add PC and pay ${peso(centavos(cost))} from the bank` : 'Add PC'}</button>
		</form>
		<form method="dialog" class="mt-2"><button class="btn btn-ghost w-full">Cancel</button></form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>Close</button></form>
</dialog>
