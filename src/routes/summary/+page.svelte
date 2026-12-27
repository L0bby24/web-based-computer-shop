<script lang="ts">
	import { app, SHOP } from '../../lib/app.svelte';
	import { day, peso } from '../../lib/format';
	import { DAY, incomePerPc, incomePerShift, results } from '../../lib/shop';

	const periods: [number, string][] = [[7, 'Last 7 days'], [30, 'Last 30 days'], [0, 'Since the start']];
	let days = $state(30);

	// Rounded to the minute so the reports do not run again every second.
	const minute = $derived(Math.floor(app.now / 60_000));
	const since = $derived(days ? minute * 60_000 - days * DAY : 0);
	const lines = $derived(app.read((db) => results(db, since)));
	const income = $derived(lines.filter((l) => l.type === 'income'));
	const expense = $derived(lines.filter((l) => l.type === 'expense'));
	const sum = (list: { amount: number }[]) => list.reduce((t, l) => t + l.amount, 0);
	const profit = $derived(sum(income) - sum(expense));
	const shifts = $derived(app.read((db) => incomePerShift(db, since)));
	// One bar per shift, or one per month when the whole history is shown.
	const bars = $derived.by(() => {
		if (days) return shifts.map((s) => ({ name: day(s.opened_at), income: s.income }));
		const months = new Map<string, number>();
		for (const s of shifts) {
			const name = new Date(s.opened_at).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' });
			months.set(name, (months.get(name) ?? 0) + s.income);
		}
		return [...months].map(([name, income]) => ({ name, income }));
	});
	const best = $derived(bars.reduce((a, b) => (b.income > a.income ? b : a), bars[0]));
	const pcs = $derived(app.read((db) => incomePerPc(db, since)));
	const top = $derived(Math.max(1, ...pcs.map((p) => p.income)));
</script>

<svelte:head><title>Summary | {SHOP}</title></svelte:head>

<div class="flex flex-wrap items-end justify-between gap-4">
	<h1>{profit >= 0 ? `The shop earned ${peso(profit)}` : `The shop lost ${peso(-profit)}`}</h1>
	<div class="flex flex-wrap gap-2" role="group" aria-label="Period">
		{#each periods as [d, label] (d)}<button class="btn {days === d ? 'btn-primary' : 'btn-outline'}" aria-pressed={days === d} onclick={() => (days = d)}>{label}</button>{/each}
	</div>
</div>

{#if best}
	<section class="panel mt-6" aria-label="Income per {days ? 'shift' : 'month'}">
		<div class="flex h-52 items-end {days ? 'gap-[2px] sm:gap-1' : 'gap-2 sm:gap-4'}">
			{#each bars as b, i (i)}
				<div class="flex-1 {b === best ? 'bg-secondary' : 'bg-accent'}" style:height="{(b.income / best.income) * 100}%" title="{b.name}: {peso(b.income)}"></div>
			{/each}
		</div>
		<p class="num mt-2 flex justify-between text-sm"><span>{bars[0].name}</span><span class="text-center">Income per {days ? 'shift' : 'month'}. Best: {best.name}, {peso(best.income)}</span><span>Today</span></p>
	</section>
{/if}

<div class="mt-6 grid items-start gap-6 xl:grid-cols-2">
	<section class="panel">
		<h2>Income and expenses</h2>
		<table class="table mt-3">
			<tbody>
				{#each income as l (l.name)}<tr><td>{l.name}</td><td class="text-right">{peso(l.amount)}</td></tr>{/each}
				<tr class="border-t-2 border-neutral font-bold"><td>Total income</td><td class="text-right">{peso(sum(income))}</td></tr>
				{#each expense as l (l.name)}<tr><td>{l.name}</td><td class="text-right">{peso(l.amount)}</td></tr>{/each}
				<tr class="border-t-2 border-neutral font-bold"><td>Total expenses</td><td class="text-right">{peso(sum(expense))}</td></tr>
				<tr class="bg-secondary font-bold text-secondary-content"><td>{profit >= 0 ? 'Profit' : 'Loss'}</td><td class="text-right">{peso(Math.abs(profit))}</td></tr>
			</tbody>
		</table>
	</section>
	<section class="panel">
		<h2>Income per PC</h2>
		<ul class="mt-3 grid gap-1.5">
			{#each pcs as p (p.name)}
				<li class="num grid grid-cols-[3.5rem_minmax(0,1fr)_4.5rem] items-center gap-2">
					<span>{p.name}</span><span class="h-5 bg-accent" style:width="{(p.income / top) * 100}%"></span><span class="text-right">{peso(p.income)}</span>
				</li>
			{/each}
		</ul>
	</section>
</div>
