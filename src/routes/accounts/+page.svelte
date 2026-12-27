<script lang="ts">
	import Banknote from '@lucide/svelte/icons/banknote';
	import Check from '@lucide/svelte/icons/check';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import X from '@lucide/svelte/icons/x';
	import { all, app, SHOP } from '../../lib/app.svelte';
	import { centavos, peso, time } from '../../lib/format';
	import { goodPin, makePin } from '../../lib/pin';
	import { acceptTopUp, addAccount, addLoad, changePin, declineTopUp, rateOf, waitingTopUps, type Member } from '../../lib/shop';

	let search = $state('');
	let memberId = $state('');
	let amount = $state<number | null>(100);
	let name = $state('');
	let username = $state('');
	let pin = $state('');
	let pinFor = $state('');
	let newPin = $state('');

	const accounts = $derived(app.read((db) => all<Member & { visits: number }>(db, 'SELECT m.*, COUNT(s.id) AS visits FROM members m LEFT JOIN sessions s ON s.member_id = m.id GROUP BY m.id ORDER BY m.name')));
	const shown = $derived(accounts.filter((m) => `${m.name} ${m.username}`.toLowerCase().includes(search.trim().toLowerCase())));
	const waiting = $derived(app.read(waitingTopUps));
	const owed = $derived(accounts.reduce((t, m) => t + m.balance, 0));
	const rate = $derived(app.read(rateOf));
	const hours = (balance: number) => (balance / rate).toLocaleString('en-PH', { maximumFractionDigits: 1 });
	const nameOf = (id: string) => accounts.find((m) => String(m.id) === id)?.name;

	function topUp(e: SubmitEvent) {
		e.preventDefault();
		app.do((db, now) => addLoad(db, Number(memberId), centavos(amount), now), `Added ${peso(centavos(amount))} to ${nameOf(memberId)}.`);
	}
	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (!goodPin(pin)) return app.say('A PIN needs 4 to 6 numbers.', true);
		const made = await makePin(pin);
		if (app.do((db) => addAccount(db, name, username, made), `${name.trim()} can now sign in.`)) name = username = pin = '';
	}
	async function resetPin(e: SubmitEvent) {
		e.preventDefault();
		if (!goodPin(newPin)) return app.say('A PIN needs 4 to 6 numbers.', true);
		const made = await makePin(newPin);
		if (app.do((db) => changePin(db, Number(pinFor), made), `${nameOf(pinFor)} has a new PIN.`)) pinFor = newPin = '';
	}
</script>

<svelte:head><title>Accounts | {SHOP}</title></svelte:head>

<h1>{waiting.length ? `${waiting.length} top-up${waiting.length > 1 ? 's' : ''} waiting` : 'No top-ups waiting'}</h1>
{#if waiting.length}
	<ul class="mt-5 grid gap-3">
		{#each waiting as t (t.id)}
			<li class="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-box bg-secondary p-4 text-secondary-content">
				<p class="num flex-1 basis-48"><strong class="font-display text-3xl font-extrabold">{peso(t.amount)}</strong> for {t.member}<br /><span class="text-sm">Asked at {time(t.requested_at)}</span></p>
				<div class="flex flex-wrap gap-2">
					<button class="btn border-0 bg-[#1d1b22] text-white" onclick={() => app.do((db, now) => acceptTopUp(db, t.id, now), `Added ${peso(t.amount)} to ${t.member}.`)}><Check class="size-5" />Cash received</button>
					<button class="btn border-[#1d1b22] bg-transparent text-[#1d1b22]" onclick={() => app.do((db, now) => declineTopUp(db, t.id, now), `Declined ${t.member}’s top-up.`)}><X class="size-5" />Decline</button>
				</div>
			</li>
		{/each}
	</ul>
{:else}
	<p class="mt-2 max-w-prose">When a customer asks for a top-up on the customer screen, it shows here. Take their cash, then accept it.</p>
{/if}

<div class="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
	<section class="panel">
		<h2>Customer accounts</h2>
		<p class="mt-1">They have {peso(owed)} in load that is not used yet.</p>
		<label class="field mt-4 max-w-sm">Find an account<input id="account-search" class="input" type="search" bind:value={search} /></label>
		<div class="mt-4 overflow-x-auto">
			<table class="table">
				<thead><tr><th>Name</th><th>Username</th><th class="text-right">Load</th><th class="text-right">Hours</th><th class="hidden text-right sm:table-cell">Visits</th></tr></thead>
				<tbody>
					{#each shown as m (m.id)}
						<tr><td class="font-semibold">{m.name}</td><td>{m.username}</td><td class="text-right">{peso(m.balance)}</td><td class="text-right">{hours(m.balance)}</td><td class="hidden text-right sm:table-cell">{m.visits}</td></tr>
					{:else}
						<tr><td colspan="5">No account matches that.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<div class="grid gap-6">
		<form class="panel" onsubmit={topUp}>
			<h2>Top up at the counter</h2>
			<label class="field mt-3">Account
				<select id="topup-account" class="select" bind:value={memberId} required>
					<option value="">Choose</option>
					{#each accounts as m (m.id)}<option value={String(m.id)}>{m.name} ({m.username})</option>{/each}
				</select>
			</label>
			<label class="field mt-3">Amount in pesos<input id="topup-amount" class="input" type="number" min="1" max="5000" step="1" required bind:value={amount} /></label>
			<button class="btn btn-secondary mt-4 w-full"><Banknote class="size-5" />Take cash and top up</button>
		</form>
		<form class="panel" onsubmit={create} autocomplete="off">
			<h2>New account</h2>
			<label class="field mt-3">Name<input id="new-name" class="input" required maxlength="40" bind:value={name} /></label>
			<label class="field mt-3">Username<input id="new-username" class="input" required maxlength="20" autocapitalize="none" spellcheck="false" bind:value={username} /></label>
			<label class="field mt-3">PIN, 4 to 6 numbers<input id="new-pin" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required bind:value={pin} /></label>
			<button class="btn btn-outline mt-3 w-full"><UserPlus class="size-5" />Create account</button>
		</form>
		<form class="panel" onsubmit={resetPin} autocomplete="off">
			<h2>Forgotten PIN</h2>
			<label class="field mt-3">Account
				<select id="pin-account" class="select" bind:value={pinFor} required>
					<option value="">Choose</option>
					{#each accounts as m (m.id)}<option value={String(m.id)}>{m.name} ({m.username})</option>{/each}
				</select>
			</label>
			<label class="field mt-3">New PIN<input id="reset-pin" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required bind:value={newPin} /></label>
			<button class="btn btn-outline mt-3 w-full"><KeyRound class="size-5" />Change PIN</button>
		</form>
	</div>
</div>
