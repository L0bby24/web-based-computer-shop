<script lang="ts">
	import Banknote from '@lucide/svelte/icons/banknote';
	import Minus from '@lucide/svelte/icons/minus';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Plus from '@lucide/svelte/icons/plus';
	import { all, app, SHOP } from '../../lib/app.svelte';
	import { centavos, peso } from '../../lib/format';
	import ItemPicture from '../../lib/ItemPicture.svelte';
	import { COUNTER_KINDS } from '../../lib/kinds';
	import { addProduct, restock, salesPerItem, sell, type Product } from '../../lib/shop';

	let salesDialog: HTMLDialogElement;
	let addDialog: HTMLDialogElement;
	let cart = $state<Record<number, number>>({});
	let itemId = $state('');
	let qty = $state<number | null>(24);

	const products = $derived(app.read((db) => all<Product>(db, 'SELECT * FROM products ORDER BY id')));
	const stocked = $derived(products.filter((p) => p.stock !== null));
	const picked = $derived(products.filter((p) => cart[p.id]));
	const total = $derived(picked.reduce((t, p) => t + p.price * cart[p.id], 0));
	const item = $derived(stocked.find((p) => String(p.id) === itemId));

	// ---------- sales of each kind ----------
	const periods = [['today', 'Today'], ['month', 'This month'], ['all', 'Since the start']] as const;
	let period = $state<(typeof periods)[number][0]>('today');
	let open = $state<Product['kind']>('snack');
	const midnight = $derived(new Date(app.now).setHours(0, 0, 0, 0));
	const since = $derived(period === 'today' ? midnight : period === 'month' ? new Date(midnight).setDate(1) : 0);
	const today = $derived(app.read((db) => salesPerItem(db, midnight)));
	const sales = $derived(app.read((db) => salesPerItem(db, since)).filter((i) => i.kind === open));
	const group = $derived(COUNTER_KINDS.find((k) => k.kind === open)!);
	const sum = (list: { amount: number }[]) => list.reduce((t, i) => t + i.amount, 0);

	function openSales(kind: Product['kind']) {
		open = kind;
		period = 'today';
		salesDialog.showModal();
	}

	// ---------- a new item ----------
	const blank = { name: '', kind: 'snack' as Product['kind'], price: null as number | null, cost: null as number | null, stock: 0 as number | null };
	let fresh = $state({ ...blank });
	let photo = $state<File | null>(null);
	let saving = $state(false);
	let addForm: HTMLFormElement;
	const service = $derived(fresh.kind === 'printing');
	const firstStock = $derived(service ? 0 : centavos(fresh.cost) * (fresh.stock ?? 0) || 0);

	async function add(e: SubmitEvent) {
		e.preventDefault();
		const save = (picture: string | null) =>
			app.do((db, now) => addProduct(db, { name: fresh.name, kind: fresh.kind, price: centavos(fresh.price), cost: service ? 0 : centavos(fresh.cost), stock: service ? null : (fresh.stock ?? NaN), picture }, now), `${fresh.name.trim()} is on the counter.`);
		saving = true;
		const saved = photo ? await app.withPicture(photo, save) : save(null);
		saving = false;
		if (!saved) return;
		addForm.reset();
		fresh = { ...blank };
		photo = null;
		addDialog.close();
	}

	function change(p: Product, by: number) {
		const next = (cart[p.id] ?? 0) + by;
		if (p.stock !== null && next > p.stock) return app.say(`Only ${p.stock} ${p.name} left.`, true);
		cart[p.id] = Math.max(0, next);
	}
	function pay() {
		const items = picked.map((p) => ({ productId: p.id, qty: cart[p.id] }));
		if (app.do((db, now) => sell(db, items, now), `Sold for ${peso(total)}.`)) cart = {};
	}
	function refill(e: SubmitEvent) {
		e.preventDefault();
		if (app.do((db, now) => restock(db, Number(itemId), qty ?? 0, now), `Added ${qty} ${item?.name}.`)) itemId = '';
	}
</script>

<svelte:head><title>Counter | {SHOP}</title></svelte:head>

<div class="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
	<section>
		<div class="flex flex-wrap items-end justify-between gap-4">
			<h1>Counter</h1>
			<button class="btn btn-outline" onclick={() => addDialog.showModal()}><Plus class="size-5" />Add product or service</button>
		</div>
		<div class="mt-6 grid gap-3 sm:grid-cols-3">
			{#each COUNTER_KINDS as { kind, label, Icon } (kind)}
				<button class="panel flex cursor-pointer flex-col justify-between gap-1 p-4! text-left hover:border-base-content!" aria-haspopup="dialog" onclick={() => openSales(kind)}>
					<span class="flex items-start gap-2 leading-tight"><Icon class="size-5 flex-none" />{label}</span>
					<span class="num"><span class="font-display text-3xl font-extrabold">{peso(sum(today.filter((i) => i.kind === kind)))}</span> today</span>
					<span class="text-sm underline underline-offset-4">See sales</span>
				</button>
			{/each}
		</div>
		<h2 class="mt-8">Sell an item</h2>
		<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 min-[120rem]:grid-cols-4">
			{#each products as p (p.id)}
				<button class="panel relative flex cursor-pointer flex-col overflow-hidden p-0! text-left hover:outline-4 hover:outline-secondary disabled:cursor-not-allowed disabled:opacity-60" disabled={p.stock === 0} onclick={() => change(p, 1)}>
					<ItemPicture item={p} class="aspect-[4/3] w-full" />
					{#if cart[p.id]}<span class="num absolute top-2 right-2 min-w-8 rounded-full bg-[#1d1b22] px-2 py-1 text-center font-semibold text-white">{cart[p.id]}<span class="sr-only"> in this sale</span></span>{/if}
					<span class="block p-3 sm:p-4">
					<span class="block font-semibold break-words">{p.name}</span>
					<span class="num my-1 block font-display text-4xl font-extrabold">{peso(p.price)}</span>
					<span class="text-sm {p.stock !== null && p.stock < 20 ? 'font-semibold text-error' : ''}">{p.stock === null ? 'No stock needed' : p.stock === 0 ? 'Out of stock' : `${p.stock} left`}</span>
					</span>
				</button>
			{/each}
		</div>
	</section>

	<div class="grid gap-6">
		<section class="panel">
			<h2>This sale</h2>
			{#if picked.length}
				<ul class="my-4 grid gap-3">
					{#each picked as p (p.id)}
						<li class="flex items-center gap-2">
							<ItemPicture item={p} class="size-12 flex-none rounded-md" />
							<span class="flex-1">{p.name}<br /><span class="num text-sm">{peso(p.price * cart[p.id])}</span></span>
							<button class="btn btn-square btn-outline" aria-label="One less {p.name}" onclick={() => change(p, -1)}><Minus class="size-4" /></button>
							<span class="num w-7 text-center font-semibold">{cart[p.id]}</span>
							<button class="btn btn-square btn-outline" aria-label="One more {p.name}" onclick={() => change(p, 1)}><Plus class="size-4" /></button>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="my-4">Choose an item to add it here.</p>
			{/if}
			<p class="num flex items-baseline justify-between border-t border-base-300 pt-3 font-display text-3xl font-extrabold"><span>Total</span><span>{peso(total)}</span></p>
			<button class="btn btn-secondary mt-4 w-full" disabled={!picked.length} onclick={pay}><Banknote class="size-5" />Take cash payment</button>
		</section>

		<form class="panel" onsubmit={refill}>
			<h2>Add stock</h2>
			<div class="mt-3 grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
				<label class="field">Item
					<select id="stock-item" class="select" bind:value={itemId} required>
						<option value="">Choose</option>
						{#each stocked as p (p.id)}<option value={String(p.id)}>{p.name}</option>{/each}
					</select>
				</label>
				<label class="field">Quantity<input id="stock-qty" class="input" type="number" min="1" step="1" required bind:value={qty} /></label>
			</div>
			<button class="btn btn-outline mt-3 w-full"><PackagePlus class="size-5" />{item && qty ? `Pay ${peso(item.cost * qty)} from the drawer` : 'Pay from the drawer'}</button>
		</form>
	</div>
</div>

<dialog bind:this={salesDialog} class="modal">
	<div class="modal-box">
		<h2 class="flex items-center gap-2"><group.Icon class="size-6 flex-none" />{group.label}: {peso(sum(sales))}</h2>
		<div class="mt-4 flex flex-wrap gap-2" role="group" aria-label="Period">
			{#each periods as [id, name] (id)}<button class="btn {period === id ? 'btn-primary' : 'btn-outline'}" aria-pressed={period === id} onclick={() => (period = id)}>{name}</button>{/each}
		</div>
		<table class="table mt-4">
			<thead><tr><th>Item</th><th class="text-right">Sold</th><th class="text-right">Sales</th></tr></thead>
			<tbody>
				{#each sales as i (i.id)}<tr><td>{i.name}</td><td class="text-right">{i.qty.toLocaleString('en-PH')}</td><td class="text-right">{peso(i.amount)}</td></tr>{/each}
				<tr class="border-t-2 border-neutral font-bold"><td>Total</td><td class="text-right">{sales.reduce((t, i) => t + i.qty, 0).toLocaleString('en-PH')}</td><td class="text-right">{peso(sum(sales))}</td></tr>
			</tbody>
		</table>
		<form method="dialog" class="mt-4"><button class="btn w-full">Close</button></form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>Close</button></form>
</dialog>

<dialog bind:this={addDialog} class="modal">
	<div class="modal-box">
		<h2>Add a product or service</h2>
		<form bind:this={addForm} class="mt-4 grid gap-3" onsubmit={add}>
			<label class="field">Type
				<select id="item-kind" class="select" bind:value={fresh.kind}><option value="snack">Snack</option><option value="drink">Drink</option><option value="printing">Service, such as scanning</option></select>
			</label>
			<label class="field">Name<input id="item-name" class="input" required maxlength="30" bind:value={fresh.name} /></label>
			<label class="field">Selling price in pesos<input id="item-price" class="input" type="number" min="0.01" step="0.01" required bind:value={fresh.price} /></label>
			{#if !service}
				<div class="grid grid-cols-2 items-end gap-3">
					<label class="field">Cost of each to you<input id="item-cost" class="input" type="number" min="0.01" step="0.01" required bind:value={fresh.cost} /></label>
					<label class="field">How many to buy now<input id="item-stock" class="input" type="number" min="0" step="1" required bind:value={fresh.stock} /></label>
				</div>
			{/if}
			<label class="field">Picture, if you have one<input id="item-picture" class="file-input h-11" type="file" accept="image/*" onchange={(e) => (photo = e.currentTarget.files?.[0] ?? null)} /></label>
			<button class="btn btn-secondary mt-2 w-full" disabled={saving}><Plus class="size-5" />{saving ? 'Saving…' : firstStock > 0 ? `Add and pay ${peso(firstStock)} from the drawer` : 'Add to the counter'}</button>
		</form>
		<form method="dialog" class="mt-2"><button class="btn btn-ghost w-full">Cancel</button></form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>Close</button></form>
</dialog>
