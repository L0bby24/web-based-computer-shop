<script lang="ts">
	import LogIn from '@lucide/svelte/icons/log-in';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Play from '@lucide/svelte/icons/play';
	import Power from '@lucide/svelte/icons/power';
	import Wallet from '@lucide/svelte/icons/wallet';
	import { all, app, one, SAMPLE_PIN, SHOP } from '../../lib/app.svelte';
	import { centavos, clock, day, duration, peso, time } from '../../lib/format';
	import { checkPin, goodPin, makePin } from '../../lib/pin';
	import TimePicker from '../../lib/TimePicker.svelte';
	import { addAccount, costOf, endSession, endsAt, extendSession, findAccount, MINUTE, MOST_MINUTES, openBill, openShiftOf, rateOf, requestTopUp, runningSessions, startSession, type Ending, type Member, type TopUp } from '../../lib/shop';

	const TAB = 'customer';

	// The sign-in belongs to this tab only, so a cashier can work in another one.
	let id = $state(Number(sessionStorage.getItem(TAB)) || 0);
	let joining = $state(false);
	let busy = $state(false);
	let name = $state('');
	let username = $state('');
	let pin = $state('');
	let amount = $state<number | null>(50);
	let pcId = $state('');
	let minutes = $state(60);
	let openTime = $state(false);

	const me = $derived(id ? app.read((db) => one<Member>(db, 'SELECT * FROM members WHERE id = ?', [id])) : undefined);
	const isOpen = $derived(!!app.read(openShiftOf));
	const free = $derived(app.read((db) => all<{ id: number; name: string }>(db, 'SELECT id, name FROM pcs WHERE in_repair = 0 AND id NOT IN (SELECT pc_id FROM sessions WHERE ended_at IS NULL) ORDER BY id')));
	const session = $derived(id ? app.read(runningSessions).find((s) => s.member_id === id) : undefined);
	const left = $derived(session ? endsAt(session) - app.now : 0);
	const bill = $derived(session && session.open_rate !== null ? openBill(session, app.now).amount : 0);
	const sellable = $derived(minutes > 0 && minutes <= MOST_MINUTES);
	const topups = $derived(id ? app.read((db) => all<TopUp>(db, 'SELECT * FROM topups WHERE member_id = ? ORDER BY id DESC LIMIT 6', [id])) : []);
	const waiting = $derived(topups.find((t) => t.status === 'waiting'));
	const visits = $derived(id ? app.read((db) => all<{ id: number; pc: string; started_at: number; minutes: number; amount: number }>(db, 'SELECT s.*, p.name AS pc FROM sessions s JOIN pcs p ON p.id = s.pc_id WHERE s.member_id = ? AND s.ended_at IS NOT NULL ORDER BY s.started_at DESC LIMIT 6', [id])) : []);
	const rate = $derived(app.read(rateOf));
	const hours = $derived(((me?.balance ?? 0) / rate).toLocaleString('en-PH', { maximumFractionDigits: 1 }));

	function enter(who: number) {
		id = who;
		sessionStorage.setItem(TAB, String(who));
		name = username = pin = '';
		joining = false;
	}
	function leave() {
		id = 0;
		sessionStorage.removeItem(TAB);
	}
	async function signIn(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		const account = app.read((db) => findAccount(db, username));
		const right = account && (await checkPin(pin, { salt: account.pin_salt, hash: account.pin_hash }));
		busy = false;
		if (right) enter(account.id);
		else {
			pin = '';
			app.say('That username and PIN do not match.', true);
		}
	}
	async function join(e: SubmitEvent) {
		e.preventDefault();
		if (!goodPin(pin)) return app.say('A PIN needs 4 to 6 numbers.', true);
		busy = true;
		const made = await makePin(pin);
		busy = false;
		let who = 0;
		if (app.do((db) => (who = addAccount(db, name, username, made)), 'Your account is ready.')) enter(who);
	}
	function ask(e: SubmitEvent) {
		e.preventDefault();
		app.do((db, now) => requestTopUp(db, id, centavos(amount), now), 'Now pay at the counter.');
	}
	function start(e: SubmitEvent) {
		e.preventDefault();
		if (app.do((db, now) => startSession(db, Number(pcId), openTime ? null : minutes, id, now), 'Your time has started.')) {
			pcId = '';
			minutes = 60;
			openTime = false;
		}
	}
	function stop() {
		let money: Ending = { refund: 0, load: 0, cash: 0 };
		if (app.do((db, now) => (money = endSession(db, session!.pc_id, now, true))))
			app.say(money.refund ? `${peso(money.refund)} of unused time went back to your load.` : money.load ? `Your session has ended. ${peso(money.load)} was paid from your load.` : 'Your session has ended.');
	}
</script>

<svelte:head><title>Customer | {SHOP}</title></svelte:head>

{#if !me}
	<div class="mx-auto max-w-md">
		<h1>{joining ? 'Create your account' : 'Sign in to play'}</h1>
		<form class="panel mt-6" onsubmit={joining ? join : signIn}>
			{#if joining}<label class="field mb-3">Your name<input id="join-name" class="input" required maxlength="40" autocomplete="name" bind:value={name} /></label>{/if}
			<label class="field">Username<input id="login-username" class="input" required maxlength="20" autocapitalize="none" spellcheck="false" autocomplete="username" bind:value={username} /></label>
			<label class="field mt-3">PIN{joining ? ', 4 to 6 numbers' : ''}<input id="login-pin" class="input" type="password" inputmode="numeric" maxlength="6" required autocomplete={joining ? 'new-password' : 'current-password'} bind:value={pin} /></label>
			<button class="btn btn-secondary mt-5 w-full" disabled={busy}><LogIn class="size-5" />{joining ? 'Create account' : 'Sign in'}</button>
		</form>
		<button class="btn btn-ghost mt-3 w-full" onclick={() => (joining = !joining)}>{joining ? 'I already have an account' : 'Create an account'}</button>
		{#if !joining}<p class="mt-4 text-center text-sm">To try the demo, use <strong>rica</strong> with PIN <strong>{SAMPLE_PIN}</strong>.</p>{/if}
		<p class="mt-2 text-center text-sm">This is a demo, so don’t use a PIN you use anywhere else.</p>
	</div>
{:else}
	<div class="flex flex-wrap items-end justify-between gap-4">
		<h1>{me.name}, you have {peso(me.balance)}</h1>
		<button class="btn btn-outline" onclick={leave}><LogOut class="size-5" />Sign out</button>
	</div>
	<p class="mt-2">Your load is good for {hours} hours at {peso(rate)} an hour.</p>

	<div class="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
		<section class="panel">
			{#if session}
				{const isOpenTime = $derived(session.open_rate !== null)}
				{const low = $derived(isOpenTime ? bill > me.balance : left <= 5 * MINUTE)}
				<div class="rounded-2xl bg-neutral p-4 pb-6">
					<div class="flex aspect-video flex-col items-center justify-center rounded-md {low ? 'bg-error text-error-content' : 'bg-accent text-accent-content'}">
						<span class="font-display text-2xl font-extrabold">{app.read((db) => one<{ name: string }>(db, 'SELECT name FROM pcs WHERE id = ?', [session.pc_id]))?.name}</span>
						<span class="num font-display text-6xl font-extrabold sm:text-8xl">{isOpenTime ? clock(app.now - session.started_at) : left > 0 ? clock(left) : 'Time’s up'}</span>
						{#if isOpenTime}<span class="num">open time, {peso(bill)} so far</span>{:else if left > 0}<span class="num">until {time(endsAt(session))}</span>{/if}
					</div>
				</div>
				<div class="mx-auto h-6 w-16 bg-base-300"></div>
				<div class="mx-auto h-3 w-1/2 rounded-t-md bg-neutral"></div>
				{#if isOpenTime}
					<button class="btn btn-secondary mt-8 w-full" disabled={low} onclick={stop}><Power class="size-5" />End and pay {peso(bill)} from your load</button>
					<p class="mt-2 text-sm">{low ? 'Your load is not enough. Top up, or pay the rest at the counter and the cashier will end your time.' : 'You pay only for the time you use.'}</p>
				{:else}<div class="mt-8">
					<TimePicker bind:minutes {rate} allowOpen={false} />
					<div class="mt-3 grid gap-3 sm:grid-cols-2">
						<button class="btn btn-secondary" disabled={!sellable} onclick={() => app.do((db, now) => extendSession(db, session.pc_id, minutes, now), `Added ${duration(minutes)}.`)}>{sellable ? `Add ${duration(minutes)} for ${peso(costOf(minutes, rate))}` : 'Enter the time first'}</button>
						<button class="btn btn-outline" onclick={stop}><Power class="size-5" />End session</button>
					</div>
					{#if left > 0}<p class="mt-2 text-sm">Unused time goes back to your load.</p>{/if}
				</div>{/if}
			{:else}
				<h2>Use a PC</h2>
				{#if !isOpen}
					<p class="mt-2">The counter is closed right now. You can start once the cashier opens a shift.</p>
				{:else}
					<form class="mt-3" onsubmit={start}>
						<fieldset>
							<legend class="mb-1 font-semibold">Free PCs</legend>
							<div class="grid grid-cols-3 gap-2 sm:grid-cols-5">
								{#each free as pc (pc.id)}
									<button type="button" class="btn {pcId === String(pc.id) ? 'btn-primary' : 'btn-outline'}" aria-pressed={pcId === String(pc.id)} onclick={() => (pcId = String(pc.id))}>{pc.name}</button>
								{:else}<p class="col-span-full">Every PC is in use.</p>{/each}
							</div>
						</fieldset>
						<fieldset class="mt-5"><legend class="mb-1 font-semibold">Time</legend><TimePicker bind:minutes bind:open={openTime} {rate} allowOpen /></fieldset>
						<button class="btn btn-secondary mt-5 w-full" disabled={!pcId || (!openTime && !sellable)}><Play class="size-5" />{!pcId ? 'Choose a PC first' : openTime ? 'Start open time' : sellable ? `Start ${duration(minutes)} for ${peso(costOf(minutes, rate))}` : 'Enter the time first'}</button>
					</form>
				{/if}
				<p class="mt-3 text-sm">This demo runs the timer only. It does not unlock a real PC.</p>
			{/if}
		</section>

		<section class="panel">
			<h2>Top up</h2>
			{#if waiting}
				<p class="num mt-3"><strong class="font-display text-4xl font-extrabold">{peso(waiting.amount)}</strong><br />Pay this at the counter. It is added when the cashier accepts it.</p>
			{:else}
				<form onsubmit={ask}>
					<div class="mt-3 grid grid-cols-4 gap-2">
						{#each [20, 50, 100, 200] as p (p)}<button type="button" class="btn num px-1 {amount === p ? 'btn-primary' : 'btn-outline'}" aria-pressed={amount === p} onclick={() => (amount = p)}>{peso(p * 100)}</button>{/each}
					</div>
					<label class="field mt-3">Amount in pesos<input id="ask-amount" class="input" type="number" min="1" max="5000" step="1" required bind:value={amount} /></label>
					<button class="btn btn-secondary mt-4 w-full"><Wallet class="size-5" />Ask for top-up</button>
				</form>
			{/if}
		</section>
	</div>

	<div class="mt-6 grid items-start gap-6 md:grid-cols-2">
		<section class="panel">
			<h2>Your last visits</h2>
			<table class="table mt-3"><tbody>
				{#each visits as v (v.id)}<tr><td>{day(v.started_at)}</td><td>{v.pc}</td><td>{duration(v.minutes)}</td><td class="text-right">{peso(v.amount)}</td></tr>{:else}<tr><td>No visits yet.</td></tr>{/each}
			</tbody></table>
		</section>
		<section class="panel">
			<h2>Your last top-ups</h2>
			<table class="table mt-3"><tbody>
				{#each topups as t (t.id)}<tr><td>{day(t.requested_at)}</td><td>{t.status === 'waiting' ? 'Waiting at the counter' : t.status === 'paid' ? 'Added' : 'Declined'}</td><td class="text-right">{peso(t.amount)}</td></tr>{:else}<tr><td>No top-ups yet.</td></tr>{/each}
			</tbody></table>
		</section>
	</div>
{/if}
