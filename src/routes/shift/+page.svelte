<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import Play from '@lucide/svelte/icons/play';
	import { all, app, CASHIER, SHOP } from '../../lib/app.svelte';
	import { centavos, day, peso, time } from '../../lib/format';
	import { balanceOf, BILLS, closeShift, openShift, openShiftOf, type Shift } from '../../lib/shop';

	const bills = [1000, 500, 200, 100, 50, 20, 10, 5, 1];
	let pieces = $state<Record<number, number | null>>({});
	let keep = $state<number | null>(1500);

	const shift = $derived(app.read(openShiftOf));
	const expected = $derived(app.read((db) => balanceOf(db, 'Cash')));
	const moves = $derived(
		shift ? app.read((db) => all<{ account: string; amount: number }>(db, `SELECT o.account, SUM(o.credit - o.debit) AS amount FROM entries e JOIN lines o ON o.entry_id = e.id AND o.account IN ('PC rental','Member load','Counter sales','Repairs',${BILLS.map((b) => `'${b}'`).join(',')}) WHERE e.shift_id = ? AND EXISTS (SELECT 1 FROM lines c WHERE c.entry_id = e.id AND c.account = 'Cash') GROUP BY o.account`, [shift.id])) : []
	);
	const move = (account: string) => moves.find((m) => m.account === account)?.amount ?? 0;
	// Stock purchases are the only other thing that changes the drawer, so they are what is left over.
	const rows = $derived.by(() => {
		if (!shift) return [];
		const known = [
			['Cash at opening', shift.opening_cash],
			['PC time paid in cash', move('PC rental')],
			['Account top-ups', move('Member load')],
			['Counter sales', move('Counter sales')],
			['Repairs paid', move('Repairs')],
			['Bills paid', BILLS.reduce((t, b) => t + move(b), 0)]
		] as [string, number][];
		const stock = expected - known.reduce((t, [, v]) => t + v, 0);
		return [...known, ['Stock bought', stock] as [string, number]].filter(([, v], i) => i === 0 || v);
	});
	const counted = $derived(bills.reduce((t, b) => t + b * 100 * (pieces[b] || 0), 0));
	const difference = $derived(counted - expected);
	const past = $derived(app.read((db) => all<Shift>(db, 'SELECT * FROM shifts WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT 10')));

	const verdict = (d: number) => (d === 0 ? 'Exact' : `${peso(Math.abs(d))} ${d < 0 ? 'short' : 'over'}`);

	function close(e: SubmitEvent) {
		e.preventDefault();
		if (app.do((db, now) => closeShift(db, counted, centavos(keep), now), `Shift closed. ${verdict(difference)}.`)) pieces = {};
	}
	function start(e: SubmitEvent) {
		e.preventDefault();
		app.do((db, now) => openShift(db, CASHIER, now), 'Shift opened.');
	}
</script>

<svelte:head><title>Shift | {SHOP}</title></svelte:head>

{#if shift}
	<h1>The drawer should have {peso(expected)}</h1>
	<p class="mt-2">{shift.cashier} opened this shift on {day(shift.opened_at)} at {time(shift.opened_at)}.</p>
	<div class="mt-6 grid items-start gap-6 xl:grid-cols-2">
		<section class="panel">
			<h2>Where it came from</h2>
			<table class="table mt-3">
				<tbody>
					{#each rows as [name, amount] (name)}<tr><td>{name}</td><td class="text-right">{peso(amount)}</td></tr>{/each}
					<tr class="border-t-2 border-neutral font-bold"><td>Expected cash</td><td class="text-right">{peso(expected)}</td></tr>
				</tbody>
			</table>
		</section>
		<form class="panel" onsubmit={close}>
			<h2>Count the cash</h2>
			<p class="mt-1 text-sm">Enter how many of each bill and coin.</p>
			<div class="mt-4 grid grid-cols-3 gap-3">
				{#each bills as b (b)}
					<label class="field num">{peso(b * 100)}<input id="count-{b}" class="input" type="number" min="0" step="1" placeholder="0" bind:value={pieces[b]} /></label>
				{/each}
			</div>
			<p class="num mt-5 flex items-baseline justify-between font-display text-3xl font-extrabold">
				<span>{peso(counted)}</span>
				{#if counted}<span class={difference ? 'text-error' : ''}>{verdict(difference)}</span>{/if}
			</p>
			<label class="field mt-4">Leave in the drawer for change, in pesos<input id="keep" class="input" type="number" min="0" step="1" required bind:value={keep} /></label>
			<button class="btn btn-secondary mt-4 w-full" disabled={!counted}><Lock class="size-5" />Close shift and bank the rest</button>
		</form>
	</div>
{:else}
	<h1>No shift is open</h1>
	<form class="panel mt-4 max-w-sm" onsubmit={start}>
		<p class="num">The drawer has {peso(expected)} for change. This shift will be under {CASHIER}.</p>
		<button class="btn btn-secondary mt-4 w-full"><Play class="size-5" />Open shift</button>
	</form>
{/if}

<section class="panel mt-6">
	<h2>Last 10 shifts</h2>
	<div class="mt-3 overflow-x-auto">
		<table class="table">
			<thead><tr><th>Day</th><th>Cashier</th><th class="text-right">Expected</th><th class="text-right">Counted</th><th class="text-right">Result</th></tr></thead>
			<tbody>
				{#each past as s (s.id)}
					{const d = $derived(s.counted! - s.expected!)}
					<tr><td>{day(s.opened_at)}</td><td>{s.cashier}</td><td class="text-right">{peso(s.expected!)}</td><td class="text-right">{peso(s.counted!)}</td><td class="text-right {d ? 'font-semibold text-error' : ''}">{verdict(d)}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>
