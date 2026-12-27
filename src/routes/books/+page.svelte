<script lang="ts">
	import { all, app, SHOP } from '../../lib/app.svelte';
	import { day, peso, time } from '../../lib/format';
	import { trialBalance } from '../../lib/shop';

	type Row = { id: number; at: number; memo: string; account: string; debit: number; credit: number };
	let shown = $state(10);

	const accounts = $derived(app.read(trialBalance));
	const debit = $derived(accounts.reduce((t, a) => t + a.debit, 0));
	const credit = $derived(accounts.reduce((t, a) => t + a.credit, 0));
	const entries = $derived.by(() => {
		const rows = app.read((db) => all<Row>(db, 'SELECT e.id, e.at, e.memo, l.account, l.debit, l.credit FROM (SELECT * FROM entries ORDER BY id DESC LIMIT ?) e JOIN lines l ON l.entry_id = e.id ORDER BY e.id DESC, l.rowid', [shown]));
		const list: { id: number; at: number; memo: string; lines: Row[] }[] = [];
		for (const r of rows) {
			if (list.at(-1)?.id !== r.id) list.push({ id: r.id, at: r.at, memo: r.memo, lines: [] });
			list.at(-1)!.lines.push(r);
		}
		return list;
	});
</script>

<svelte:head><title>Books | {SHOP}</title></svelte:head>

<h1>{debit === credit ? 'The books balance' : 'The books do not balance'}</h1>
<p class="mt-2 max-w-prose">Each sale, top-up, repair and bill is recorded twice: once as a debit and once as a credit.</p>

<div class="mt-6 grid items-start gap-6 xl:grid-cols-2">
	<section class="panel overflow-x-auto">
		<h2>Trial balance</h2>
		<table class="table mt-3">
			<thead><tr><th>Account</th><th class="text-right">Debit</th><th class="text-right">Credit</th></tr></thead>
			<tbody>
				{#each accounts as a (a.name)}<tr><td>{a.name}</td><td class="text-right">{a.debit ? peso(a.debit) : ''}</td><td class="text-right">{a.credit ? peso(a.credit) : ''}</td></tr>{/each}
				<tr class="bg-secondary font-bold text-secondary-content"><td>Total</td><td class="text-right">{peso(debit)}</td><td class="text-right">{peso(credit)}</td></tr>
			</tbody>
		</table>
	</section>
	<section class="panel overflow-x-auto">
		<h2>Latest entries</h2>
		<ol class="mt-3 divide-y divide-base-300">
			{#each entries as e (e.id)}
				<li class="py-3">
					<p class="flex justify-between gap-3"><strong>{e.memo}</strong><span class="flex-none text-sm">{day(e.at)}, {time(e.at)}</span></p>
					{#each e.lines as l, i (i)}
						<p class="num grid grid-cols-[minmax(0,1fr)_5rem_5rem] text-sm"><span class={l.credit ? 'pl-5' : ''}>{l.account}</span><span class="text-right">{l.debit ? peso(l.debit) : ''}</span><span class="text-right">{l.credit ? peso(l.credit) : ''}</span></p>
					{/each}
				</li>
			{/each}
		</ol>
		<button class="btn btn-outline mt-3" onclick={() => (shown += 20)}>Show 20 more</button>
	</section>
</div>
