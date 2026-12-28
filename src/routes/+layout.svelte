<script lang="ts">
	import BookOpen from '@lucide/svelte/icons/book-open';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import CircleUserRound from '@lucide/svelte/icons/circle-user-round';
	import Clock from '@lucide/svelte/icons/clock';
	import Cpu from '@lucide/svelte/icons/cpu';
	import Monitor from '@lucide/svelte/icons/monitor';
	import Moon from '@lucide/svelte/icons/moon';
	import Receipt from '@lucide/svelte/icons/receipt';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ShoppingBasket from '@lucide/svelte/icons/shopping-basket';
	import Store from '@lucide/svelte/icons/store';
	import Sun from '@lucide/svelte/icons/sun';
	import Users from '@lucide/svelte/icons/users';
	import Wallet from '@lucide/svelte/icons/wallet';
	import Wrench from '@lucide/svelte/icons/wrench';
	import '../app.css';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { app, CASHIER, SHOP } from '../lib/app.svelte';
	import { peso } from '../lib/format';
	import { balanceOf, openShiftOf, waitingTopUps } from '../lib/shop';

	let { children } = $props();
	let confirmReset: HTMLDialogElement;

	const groups = [
		['Front desk', [['/', 'PCs', Monitor], ['/counter', 'Counter', ShoppingBasket], ['/accounts', 'Accounts', Users], ['/shift', 'Shift', Clock]]],
		['Records', [['/calendar', 'Calendar', CalendarDays], ['/receipts', 'Receipts', Receipt], ['/records', 'PC records', Wrench], ['/pc-list', 'PC list', Cpu]]],
		['Money', [['/summary', 'Summary', ChartColumn], ['/books', 'Books', BookOpen]]]
	] as const;
	const path = $derived(page.url.pathname.replace(/\/$/, ''));
	const customer = $derived(path === resolve('/customer'));
	const shift = $derived(app.ready ? app.read(openShiftOf) : undefined);
	const drawer = $derived(app.ready ? app.read((db) => balanceOf(db, 'Cash')) : 0);
	const waiting = $derived(app.ready ? app.read(waitingTopUps).length : 0);

	let message: HTMLDivElement;

	onMount(() => app.start());
	// Opened again for each message, so it always sits on top of an open pop-up.
	$effect(() => {
		if (message.matches(':popover-open')) message.hidePopover();
		if (app.notice) message.showPopover();
	});
</script>

<header class="sign">
	<div class="wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
		<a href={resolve(customer ? '/customer' : '/')} class="flex items-center gap-2.5 font-display text-2xl font-extrabold"><Store class="size-7 flex-none" />{SHOP}</a>
		<div class="flex flex-wrap items-center gap-x-5 text-sm">
			{#if app.ready && !customer}
				<p class="flex items-center gap-1.5"><CircleUserRound class="size-5" /><span><span class="sr-only">Signed in as </span><strong>{CASHIER}</strong>, cashier</span></p>
				<p class="num flex items-center gap-1.5"><Wallet class="size-5" />{#if shift}{peso(drawer)} in the drawer{:else}No shift is open{/if}</p>
			{/if}
			<a class="flex min-h-11 items-center font-semibold underline underline-offset-4" href={resolve(customer ? '/' : '/customer')}>{customer ? 'Cashier screen' : 'Customer screen'}</a>
			<button class="theme" role="switch" aria-checked={app.dark} aria-label="Dark mode" title={app.dark ? 'Use light mode' : 'Use dark mode'} onclick={() => app.toggleDark()}>
				<Sun class="size-4" /><Moon class="size-4" />
				<span>{#if app.dark}<Moon class="size-4" />{:else}<Sun class="size-4" />{/if}</span>
			</button>
		</div>
	</div>
</header>

<div class="wrap flex-1 {customer ? '' : 'lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8'}">
	{#if !customer}
		<nav class="menu-bar" aria-label="Main">
			{#each groups as [group, links] (group)}
				<div class="flex lg:block">
					<p class="hidden px-3 pb-1 text-sm lg:block">{group}</p>
					{#each links as [to, label, Icon] (to)}
						<a href={resolve(to)} aria-current={path === resolve(to).replace(/\/$/, '') ? 'page' : undefined}>
							<Icon class="size-5 flex-none" />{label}{#if to === '/accounts' && waiting}<span class="num ml-auto rounded-full bg-error px-2 text-sm text-error-content">{waiting}<span class="sr-only"> top-ups waiting</span></span>{/if}
						</a>
					{/each}
				</div>
			{/each}
		</nav>
	{/if}
	<main class="min-w-0 py-6 lg:py-8">
		{#if app.ready}
			{@render children()}
		{:else if app.failed}
			<p role="alert">{app.failed}</p>
		{:else}
			<p>Opening the shop…</p>
		{/if}
	</main>
</div>

<footer class="border-t border-base-300 py-5">
	<div class="wrap flex flex-wrap items-center justify-between gap-3 text-sm">
		<p>Demo with made-up people and sales. Your changes stay in this browser, and the demo starts over after an hour without any.</p>
		{#if !customer}<button class="btn btn-outline" onclick={() => confirmReset.showModal()} disabled={!app.ready}><RotateCcw class="size-4" />Restore sample data</button>{/if}
	</div>
</footer>

<dialog bind:this={confirmReset} class="modal">
	<div class="modal-box">
		<h2>Restore the sample data?</h2>
		<p class="py-4">This replaces every change you made in this browser, including accounts and receipt pictures.</p>
		<form method="dialog" class="flex justify-end gap-2">
			<button class="btn">Keep my changes</button>
			<button class="btn btn-error" onclick={() => app.reset()}>Restore</button>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>Close</button></form>
</dialog>

<div bind:this={message} popover="manual" class="notice" role="status">
	{#if app.notice}
		<div class="rounded-box px-4 py-3 font-semibold whitespace-normal {app.notice.bad ? 'bg-error text-error-content' : 'bg-neutral text-neutral-content'}">{app.notice.text}</div>
	{/if}
</div>
