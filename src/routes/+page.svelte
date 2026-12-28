<script lang="ts">
	import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';
	import Play from '@lucide/svelte/icons/play';
	import InfinityIcon from '@lucide/svelte/icons/infinity';
	import Plus from '@lucide/svelte/icons/plus';
	import Power from '@lucide/svelte/icons/power';
	import Tag from '@lucide/svelte/icons/tag';
	import Wrench from '@lucide/svelte/icons/wrench';
	import { all, app, SHOP } from '../lib/app.svelte';
	import { centavos, clock, date, duration, peso, time } from '../lib/format';
	import TimePicker, { TIMES } from '../lib/TimePicker.svelte';
	import { costOf, endSession, endsAt, extendSession, MINUTE, MOST_MINUTES, openBill, rateOf, runningSessions, setRate, startSession, transferSession, type Ending, type Member, type Pc, type Rate } from '../lib/shop';

	let dialog: HTMLDialogElement;
	let rateDialog: HTMLDialogElement;
	let newRate = $state<number | null>(null);
	let chosen = $state<number | null>(null);
	let minutes = $state(60);
	let openTime = $state(false);
	let opened = $state(0); // counts up, so the time boxes start fresh each time a PC is opened
	let memberId = $state('');
	let moveTo = $state('');

	const rate = $derived(app.read(rateOf));
	const rates = $derived(app.read((db) => all<Rate>(db, 'SELECT * FROM rates WHERE at > 0 ORDER BY id DESC LIMIT 5')));
	const pcs = $derived(app.read((db) => all<Pc>(db, 'SELECT * FROM pcs ORDER BY id')));
	const members = $derived(app.read((db) => all<Member>(db, 'SELECT * FROM members ORDER BY name')));
	const sessions = $derived(new Map(app.read(runningSessions).map((s) => [s.pc_id, s])));
	const tiles = $derived(
		pcs.map((pc) => {
			const session = sessions.get(pc.id);
			const left = session ? endsAt(session) - app.now : 0;
			const state = pc.in_repair ? 'repair' : !session ? 'free' : session.open_rate !== null ? 'open' : left <= 0 ? 'over' : left <= 5 * MINUTE ? 'soon' : 'used';
			return { pc, session, left, state };
		})
	);
	const count = (...states: string[]) => tiles.filter((t) => states.includes(t.state)).length;
	const free = $derived(tiles.filter((t) => t.state === 'free'));
	const open = $derived(tiles.find((t) => t.pc.id === chosen));
	const bill = $derived(open?.session && open.state === 'open' ? openBill(open.session, app.now).amount : 0);
	const fromLoad = $derived(Math.min(bill, members.find((m) => m.id === open?.session?.member_id)?.balance ?? 0));
	const sellable = $derived(minutes > 0 && minutes <= MOST_MINUTES);
	const attention = $derived(count('soon', 'over'));

	const screen: Record<string, string> = {
		free: 'bg-base-100 text-base-content',
		used: 'bg-accent text-accent-content',
		open: 'bg-secondary text-secondary-content',
		soon: 'bg-error text-error-content',
		over: 'bg-error text-error-content',
		repair: 'bg-base-300 text-base-content'
	};

	function openRate() {
		newRate = rate / 100;
		rateDialog.showModal();
	}
	function saveRate(e: SubmitEvent) {
		e.preventDefault();
		if (app.do((db, now) => setRate(db, centavos(newRate), now), `PC time is now ${peso(centavos(newRate))} an hour.`)) rateDialog.close();
	}
	function choose(id: number) {
		chosen = id;
		opened++;
		minutes = 60;
		openTime = false;
		memberId = moveTo = '';
		dialog.showModal();
	}
	function act(change: Parameters<typeof app.do>[0], done: string) {
		if (app.do(change, done)) dialog.close();
	}
	function end() {
		const pc = open!.pc;
		let money: Ending = { refund: 0, load: 0, cash: 0 };
		if (app.do((db, now) => (money = endSession(db, pc.id, now)))) {
			dialog.close();
			const parts = [
				money.refund && `${peso(money.refund)} went back to load.`,
				money.load && `${peso(money.load)} was paid from load.`,
				money.cash && `Collect ${peso(money.cash)} in cash.`
			];
			app.say([`${pc.name} is free.`, ...parts.filter(Boolean)].join(' '));
		}
	}
</script>

<svelte:head><title>PCs | {SHOP}</title></svelte:head>

<div class="flex flex-wrap items-end justify-between gap-4">
	<h1>{free.length} {free.length === 1 ? 'PC is' : 'PCs are'} free</h1>
	<button class="btn btn-outline" onclick={openRate}><Tag class="size-5" /><span class="num">{peso(rate)} an hour</span><span class="font-normal underline underline-offset-4">Change</span></button>
</div>
<p class="mt-2 mb-6">
	{count('used', 'open', 'soon', 'over')} in use{#if attention}, <strong class="text-error">{attention} out of time or nearly</strong>{/if}{#if count('repair')}, {count('repair')} under repair{/if}. Choose a PC to start or manage it.
</p>

<div class="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-7">
	{#each tiles as { pc, session, left, state } (pc.id)}
		<button class="group cursor-pointer text-left" onclick={() => choose(pc.id)}>
			<!-- A monitor: bezel, screen, stand and base. -->
			<span class="block rounded-lg bg-neutral p-2 pb-3 group-hover:outline-4 group-hover:outline-secondary">
				<span class="flex aspect-[16/10] flex-col items-center justify-center rounded-sm {screen[state]}">
					{#if state === 'free'}<span class="font-display text-3xl font-extrabold">Free</span>
					{:else if state === 'repair'}<Wrench class="size-5" /><span class="font-display text-2xl font-extrabold">Repair</span>
					{:else if state === 'over'}<span class="font-display text-2xl font-extrabold">Time’s up</span>
					{:else if state === 'open'}<span class="num font-display text-3xl font-extrabold">{clock(app.now - session!.started_at)}</span><span class="num text-sm">open, {peso(openBill(session!, app.now).amount)}</span>
					{:else}<span class="num font-display text-3xl font-extrabold">{clock(left)}</span><span class="text-sm">until {time(endsAt(session!))}</span>{/if}
				</span>
			</span>
			<span class="mx-auto block h-3 w-6 bg-base-300"></span>
			<span class="mx-auto block h-1.5 w-1/2 rounded-t-sm bg-neutral"></span>
			<span class="mt-2 flex justify-between gap-2"><strong>{pc.name}</strong><span class="truncate">{session ? (session.member ?? 'Walk-in') : ''}</span></span>
		</button>
	{/each}
</div>

<dialog bind:this={dialog} class="modal">
	<div class="modal-box">
		{#if open}
			{const { pc, session, state } = $derived(open)}
			<h2>{pc.name}</h2>
			{#if state === 'repair'}
				<p class="py-4">This PC is under repair. You can mark it as working in PC records.</p>
			{:else}
				{#if session && state === 'open'}
					<p class="num mt-2">{session.member ?? 'Walk-in'}, open time since {time(session.started_at)} at {peso(session.open_rate!)} an hour.</p>
					<p class="num mt-4 flex items-baseline justify-between rounded-md bg-base-200 px-4 py-3">
						<span>{duration(openBill(session, app.now).minutes)} so far</span><strong class="font-display text-4xl font-extrabold">{peso(bill)}</strong>
					</p>
					{#if session.member}<p class="num mt-2 text-sm">{peso(fromLoad)} from {session.member}’s load{#if bill > fromLoad}, {peso(bill - fromLoad)} in cash{/if}.</p>{/if}
				{:else if session}
					<p class="num mt-2">
						{session.member ?? 'Walk-in'}, {peso(session.amount)} for {duration(session.minutes)}.
						{state === 'over' ? 'Time has run out.' : `Ends at ${time(endsAt(session))}.`}
					</p>
				{/if}
				{#if state !== 'open'}<fieldset class="mt-4">
					<legend class="mb-1 font-semibold">{session ? 'Add time' : 'Time'}</legend>
					{#key opened}<TimePicker bind:minutes bind:open={openTime} {rate} allowOpen={!session} />{/key}
				</fieldset>{/if}
				{#if session}
					{#if state !== 'open'}<button class="btn btn-secondary mt-4 w-full" disabled={!sellable} onclick={() => act((db, now) => extendSession(db, pc.id, minutes, now), `Added ${duration(minutes)} to ${pc.name}.`)}>
						<Plus class="size-5" />
						{#if sellable}Add {duration(minutes)}, {peso(costOf(minutes, rate))} from {session.member ? `${session.member}’s load` : 'cash'}{:else}Enter the time first{/if}
					</button>{/if}
					<div class="mt-6 flex items-end gap-2">
						<label class="field flex-1">Move to another PC
							<select id="move-to" class="select" bind:value={moveTo}>
								<option value="">Choose a free PC</option>
								{#each free as f (f.pc.id)}<option value={String(f.pc.id)}>{f.pc.name}</option>{/each}
							</select>
						</label>
						<button class="btn btn-outline" disabled={!moveTo} onclick={() => act((db) => transferSession(db, pc.id, Number(moveTo)), `Moved to PC ${moveTo}.`)}><ArrowRightLeft class="size-4" />Move</button>
					</div>
					<button class="btn btn-error mt-6 w-full" onclick={end}><Power class="size-5" />{state !== 'open' ? 'End session' : bill > fromLoad ? `Take ${peso(bill - fromLoad)} in cash and end` : `End and pay ${peso(bill)} from load`}</button>
					{#if state !== 'over' && state !== 'open'}
						<p class="mt-2 text-sm">{session.member ? 'Unused time goes back to the member’s load.' : 'Unused walk-in time is not refunded.'}</p>
					{/if}
				{:else}
					<label class="field mt-4">{openTime ? 'Customer' : 'Paid by'}
						<select id="paid-by" class="select" bind:value={memberId}>
							<option value="">Walk-in, cash</option>
							{#each members as m (m.id)}<option value={String(m.id)}>{m.name}, {peso(m.balance)} load</option>{/each}
						</select>
					</label>
					<button class="btn btn-secondary mt-6 w-full" disabled={!openTime && !sellable} onclick={() => act((db, now) => startSession(db, pc.id, openTime ? null : minutes, memberId ? Number(memberId) : null, now), `${pc.name} started.`)}>
						{#if openTime}<InfinityIcon class="size-5" />Start open time{:else}<Play class="size-5" />{sellable ? `Start ${duration(minutes)} for ${peso(costOf(minutes, rate))}` : 'Enter the time first'}{/if}
					</button>
				{/if}
			{/if}
		{/if}
		<form method="dialog" class="mt-4"><button class="btn btn-ghost w-full">Close</button></form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>Close</button></form>
</dialog>

<dialog bind:this={rateDialog} class="modal">
	<div class="modal-box">
		<h2>Hourly rate</h2>
		<form class="mt-4" onsubmit={saveRate}>
			<label class="field">Pesos for one hour<input id="rate" class="input" type="number" min="1" max="1000" step="0.01" required bind:value={newRate} /></label>
			{#if newRate && newRate > 0}
				<dl class="num mt-4 grid grid-cols-4 gap-2 text-center">
					{#each TIMES as m (m)}<div class="rounded-md bg-base-200 py-2"><dt class="text-sm">{duration(m)}</dt><dd class="font-semibold">{peso(costOf(m, centavos(newRate)))}</dd></div>{/each}
				</dl>
			{/if}
			<p class="mt-4 text-sm">The new rate is for time sold from now on. Time already paid for and open time already running do not change.</p>
			<button class="btn btn-secondary mt-4 w-full">Save rate</button>
		</form>
		{#if rates.length}
			<h3 class="mt-6 font-semibold">Last changes</h3>
			<ul class="num mt-1 text-sm">{#each rates as r (r.id)}<li class="flex justify-between py-1"><span>{date(r.at)}, {time(r.at)}</span><span>{peso(r.per_hour)}</span></li>{/each}</ul>
		{/if}
		<form method="dialog" class="mt-4"><button class="btn btn-ghost w-full">Close</button></form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>Close</button></form>
</dialog>
