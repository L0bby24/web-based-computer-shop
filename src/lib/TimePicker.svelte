<script lang="ts" module>
	export const TIMES = [30, 60, 120, 180];
</script>

<script lang="ts">
	import InfinityIcon from '@lucide/svelte/icons/infinity';
	import { duration, peso } from './format';
	import { costOf, MOST_MINUTES } from './shop';

	type Props = { minutes: number; open?: boolean; rate: number; allowOpen: boolean };
	let { minutes = $bindable(), open = $bindable(false), rate, allowOpen }: Props = $props();

	// What is typed in the two boxes. An empty box counts as zero.
	const first = () => minutes;
	let hours = $state<number | null>(Math.floor(first() / 60));
	let rest = $state<number | null>(first() % 60);

	function typed() {
		minutes = Math.round((hours ?? 0) * 60 + (rest ?? 0));
	}
	function pick(m: number) {
		open = false;
		minutes = m;
		hours = Math.floor(m / 60);
		rest = m % 60;
	}
</script>

<div class="grid grid-cols-4 gap-2">
	{#each TIMES as m (m)}
		{const on = $derived(!open && minutes === m)}
		<button type="button" class="btn h-auto flex-col gap-0 px-1 py-2 {on ? 'btn-primary' : 'btn-outline'}" aria-pressed={on} onclick={() => pick(m)}>
			<span class="whitespace-nowrap">{duration(m)}</span><span class="num text-sm font-normal">{peso(costOf(m, rate))}</span>
		</button>
	{/each}
	{#if allowOpen}
		<button type="button" class="btn col-span-full h-auto py-2 {open ? 'btn-primary' : 'btn-outline'}" aria-pressed={open} onclick={() => (open = !open)}>
			<InfinityIcon class="size-5" />Open time<span class="font-normal">pay when leaving</span>
		</button>
	{/if}
</div>
{#if open}
	<p class="mt-3 text-sm">No time limit. It costs {peso(rate)} an hour, counted by the minute, and is paid at the end.</p>
{:else}
	<div class="mt-3 grid grid-cols-2 gap-2">
		<label class="field">Hours<input id="time-hours" class="input" type="number" inputmode="numeric" min="0" max="24" bind:value={hours} oninput={typed} /></label>
		<label class="field">Minutes<input id="time-minutes" class="input" type="number" inputmode="numeric" min="0" max="59" bind:value={rest} oninput={typed} /></label>
	</div>
	{#if minutes > MOST_MINUTES}<p class="mt-2 text-sm text-error" role="alert">The most is {duration(MOST_MINUTES)} at once. Use open time for longer.</p>{/if}
{/if}
