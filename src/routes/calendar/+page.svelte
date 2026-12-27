<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Coins from '@lucide/svelte/icons/coins';
	import { app, one, SHOP } from '../../lib/app.svelte';
	import { peso } from '../../lib/format';
	import { KINDS } from '../../lib/kinds';
	import { monthRecord, type Day } from '../../lib/shop';

	const filters: { kind: keyof Day; label: string; phrase: string; Icon: typeof Coins }[] = [{ kind: 'total', label: 'All sales', phrase: '', Icon: Coins }, ...KINDS];
	const today = new Date();
	let shown = $state({ year: today.getFullYear(), month: today.getMonth() });
	let picked = $state<number | null>(today.getDate());
	let filter = $state<keyof Day>('total');

	const index = (year: number, month: number) => year * 12 + month;
	const firstRecord = $derived(new Date(app.read((db) => one<{ at: number }>(db, 'SELECT MIN(opened_at) AS at FROM shifts'))?.at ?? Date.now()));
	const canGoBack = $derived(index(shown.year, shown.month) > index(firstRecord.getFullYear(), firstRecord.getMonth()));
	const isThisMonth = $derived(index(shown.year, shown.month) === index(today.getFullYear(), today.getMonth()));

	const record = $derived(app.read((db) => monthRecord(db, shown.year, shown.month)));
	const title = $derived(new Date(shown.year, shown.month).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }));
	const blanks = $derived(new Date(shown.year, shown.month, 1).getDay());
	const count = $derived(new Date(shown.year, shown.month + 1, 0).getDate());
	const pickedDay = $derived(picked ? record.days.get(picked) : undefined);
	const pickedName = $derived(picked ? new Date(shown.year, shown.month, picked).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' }) : '');

	function go(by: number) {
		const d = new Date(shown.year, shown.month + by);
		shown = { year: d.getFullYear(), month: d.getMonth() };
		picked = null;
	}
</script>

<svelte:head><title>Calendar | {SHOP}</title></svelte:head>

<div class="flex flex-wrap items-end justify-between gap-4">
	<h1>{title}: {peso(record.total[filter])} {filters.find((f) => f.kind === filter)!.phrase}</h1>
	<div class="flex gap-2">
		<button class="btn btn-outline" disabled={!canGoBack} onclick={() => go(-1)}><ChevronLeft class="size-5" />Previous month</button>
		<button class="btn btn-outline" disabled={isThisMonth} onclick={() => go(1)}>Next month<ChevronRight class="size-5" /></button>
	</div>
</div>

<div class="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5" role="group" aria-label="Show on the calendar">
	{#each filters as { kind, label, Icon } (kind)}
		<button
			class="panel flex cursor-pointer flex-col justify-between gap-1 p-4! text-left first:col-span-2 md:first:col-span-1 {filter === kind ? 'border-secondary! bg-secondary! text-secondary-content' : 'hover:border-base-content!'}"
			aria-pressed={filter === kind}
			onclick={() => (filter = kind)}
		>
			<span class="flex items-start gap-2 leading-tight"><Icon class="size-5 flex-none" />{label}</span>
			<span class="num font-display text-3xl font-extrabold">{peso(record.total[kind])}</span>
		</button>
	{/each}
</div>

<div class="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
	<div class="panel grid grid-cols-7 gap-1 p-2! sm:p-4!">
		{#each ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as d (d)}<div class="pb-1 text-center text-sm font-semibold">{d}</div>{/each}
		{#each { length: blanks } as _, i (i)}<div></div>{/each}
		{#each { length: count } as _, i (i)}
			{const date = i + 1}
			{const day = $derived(record.days.get(date))}
			<button
				class="num flex min-h-16 cursor-pointer flex-col rounded-md border-2 p-1 text-left sm:min-h-24 sm:p-2 {picked === date ? 'border-base-content' : 'border-transparent'} {day ? 'bg-base-200 hover:border-base-content/40' : ''}"
				aria-pressed={picked === date}
				onclick={() => (picked = date)}
			>
				<span class="self-start text-sm {isThisMonth && date === today.getDate() ? 'rounded-sm bg-secondary px-1 font-bold text-secondary-content' : ''}">{date}</span>
				{#if day}
					<strong class="mt-auto font-display text-base sm:text-xl"><span class="hidden sm:inline">{peso(day[filter])}</span><span class="sm:hidden">{Math.round(day[filter] / 100).toLocaleString('en-PH')}</span></strong>
				{/if}
			</button>
		{/each}
	</div>

	<section class="panel" aria-live="polite">
		{#if !picked}
			<h2>Choose a day</h2>
			<p class="mt-2">Its sales show here.</p>
		{:else}
			<h2>{pickedName}</h2>
			{#if pickedDay}
				<table class="table mt-3">
					<tbody>
						{#each KINDS as { kind, label, Icon } (kind)}<tr class={filter === kind ? 'bg-secondary font-bold text-secondary-content' : ''}><td><span class="flex items-center gap-2"><Icon class="size-4 flex-none" />{label}</span></td><td class="text-right">{peso(pickedDay[kind])}</td></tr>{/each}
						<tr class="border-t-2 border-neutral font-bold"><td>Total</td><td class="text-right">{peso(pickedDay.total)}</td></tr>
					</tbody>
				</table>
			{:else}
				<p class="mt-2">No sales on this day.</p>
			{/if}
		{/if}
	</section>
</div>
