<script lang="ts">
	import Wrench from '@lucide/svelte/icons/wrench';
	import { all, app, SHOP } from '../../lib/app.svelte';
	import { centavos, date, day, peso } from '../../lib/format';
	import { addRepair, depreciated, setRepair, type Pc } from '../../lib/shop';

	let pcId = $state('');
	let note = $state('');
	let cost = $state<number | null>(null);

	const pcs = $derived(app.read((db) => all<Pc & { repairs: number }>(db, 'SELECT p.*, COALESCE(SUM(r.cost), 0) AS repairs FROM pcs p LEFT JOIN repairs r ON r.pc_id = p.id GROUP BY p.id ORDER BY p.id')));
	const repairs = $derived(app.read((db) => all<{ id: number; name: string; at: number; note: string; cost: number }>(db, 'SELECT r.*, p.name FROM repairs r JOIN pcs p ON p.id = r.pc_id ORDER BY r.at DESC')));
	const worth = $derived(pcs.reduce((t, p) => t + p.cost - depreciated(p, app.now), 0));

	function save(e: SubmitEvent) {
		e.preventDefault();
		if (app.do((db, now) => addRepair(db, Number(pcId), note, centavos(cost), now), 'Repair saved.')) {
			pcId = note = '';
			cost = null;
		}
	}
</script>

<svelte:head><title>PC records | {SHOP}</title></svelte:head>

<h1>The PCs are worth {peso(Math.round(worth / 100) * 100)} today</h1>
<p class="mt-2 max-w-prose">Each PC loses the same amount of value every day until its cost is used up.</p>

<div class="panel mt-6 overflow-x-auto">
	<table class="table">
		<thead><tr><th>PC</th><th>Bought</th><th class="text-right">Cost</th><th class="text-right">Value today</th><th>Value left</th><th class="text-right">Repairs</th><th>Status</th></tr></thead>
		<tbody>
			{#each pcs as pc (pc.id)}
				{const left = $derived(pc.cost - depreciated(pc, app.now))}
				<tr>
					<td class="font-semibold whitespace-nowrap">{pc.name}</td>
					<td class="whitespace-nowrap">{date(pc.bought_at)}</td>
					<td class="text-right">{peso(pc.cost)}</td>
					<td class="text-right">{peso(Math.round(left / 100) * 100)}</td>
					<td><span class="block h-3 w-28 bg-base-300"><span class="block h-3 bg-accent" style:width="{(left / pc.cost) * 100}%"></span></span><span class="sr-only">{Math.round((left / pc.cost) * 100)}%</span></td>
					<td class="text-right">{peso(pc.repairs)}</td>
					<td><button class="btn btn-outline whitespace-nowrap" onclick={() => app.do((db) => setRepair(db, pc.id, !pc.in_repair), pc.in_repair ? `${pc.name} is working again.` : `${pc.name} is under repair.`)}>{pc.in_repair ? 'Mark as working' : 'Send to repair'}</button></td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<div class="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
	<section class="panel">
		<h2>Repairs</h2>
		<table class="table mt-3">
			<thead><tr><th>Day</th><th>PC</th><th>Work done</th><th class="text-right">Cost</th></tr></thead>
			<tbody>
				{#each repairs as r (r.id)}<tr><td>{day(r.at)}</td><td>{r.name}</td><td>{r.note}</td><td class="text-right">{peso(r.cost)}</td></tr>{/each}
			</tbody>
		</table>
	</section>
	<form class="panel" onsubmit={save}>
		<h2>Add a repair</h2>
		<label class="field mt-3">PC
			<select id="repair-pc" class="select" required bind:value={pcId}>
				<option value="">Choose</option>
				{#each pcs as pc (pc.id)}<option value={String(pc.id)}>{pc.name}</option>{/each}
			</select>
		</label>
		<label class="field mt-3">Work done<input id="repair-note" class="input" required maxlength="80" bind:value={note} /></label>
		<label class="field mt-3">Cost in pesos<input id="repair-cost" class="input" type="number" min="1" step="0.01" required bind:value={cost} /></label>
		<button class="btn btn-secondary mt-4 w-full"><Wrench class="size-5" />Pay from the drawer</button>
	</form>
</div>
