<script lang="ts">
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import Upload from '@lucide/svelte/icons/upload';
	import { all, app, SHOP } from '../../lib/app.svelte';
	import { centavos, date, peso } from '../../lib/format';
	import Picture from '../../lib/Picture.svelte';
	import { addPicture, addReceipt, BILLS, type Bill, type Receipt } from '../../lib/shop';

	let form: HTMLFormElement;
	let viewer: HTMLDialogElement;
	let kind = $state<Bill>('Electricity');
	let amount = $state<number | null>(null);
	let paidFrom = $state<'Cash' | 'Bank'>('Cash');
	let note = $state('');
	let file = $state<File | null>(null);
	let preview = $state('');
	let saving = $state(false);
	let open = $state<Receipt | null>(null);

	const receipts = $derived(app.read((db) => all<Receipt>(db, 'SELECT * FROM receipts ORDER BY at DESC, id DESC')));
	const total = $derived(receipts.reduce((t, r) => t + r.amount, 0));

	$effect(() => {
		if (!file) return void (preview = '');
		const url = URL.createObjectURL(file);
		preview = url;
		return () => URL.revokeObjectURL(url);
	});

	async function keep(photo: File, record: (key: string) => boolean) {
		saving = true;
		const kept = await app.withPicture(photo, record);
		saving = false;
		return kept;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!file) return;
		const bill = { kind, amount: centavos(amount), paid_from: paidFrom, note };
		if (await keep(file, (picture) => app.do((db, now) => addReceipt(db, { ...bill, picture }, now), 'Receipt saved.'))) {
			form.reset();
			file = null;
			amount = null;
			note = '';
		}
	}
	async function attach(receipt: Receipt, e: Event & { currentTarget: HTMLInputElement }) {
		const photo = e.currentTarget.files?.[0];
		if (photo) await keep(photo, (picture) => app.do((db) => addPicture(db, receipt.id, picture), 'Picture added.'));
	}
	function view(r: Receipt) {
		open = r;
		viewer.showModal();
	}
</script>

<svelte:head><title>Receipts | {SHOP}</title></svelte:head>

<div class="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
	<section class="order-2 xl:order-1">
		<h1>{peso(total)} in bills</h1>
		<ul class="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 min-[120rem]:grid-cols-5">
			{#each receipts as r (r.id)}
				<li>
					{#if r.picture}
						<button class="block aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-box bg-base-200 hover:outline-4 hover:outline-secondary" onclick={() => view(r)}>
							<Picture id={r.picture} alt="Open the {r.kind} receipt" class="h-full w-full object-cover" />
						</button>
					{:else}
						<label class="flex aspect-[3/4] w-full cursor-pointer flex-col items-center justify-center rounded-box border-2 border-dashed border-base-300 p-3 text-center focus-within:outline-2 hover:border-base-content">
							<ImagePlus class="mb-2 size-7" />No picture yet<span class="font-semibold underline underline-offset-4">Add one</span>
							<input id="attach-{r.id}" class="sr-only" type="file" accept="image/*" disabled={saving} onchange={(e) => attach(r, e)} />
						</label>
					{/if}
					<p class="num mt-2 flex flex-wrap justify-between gap-x-2"><strong>{r.kind}</strong><span>{peso(r.amount)}</span></p>
					<p class="text-sm">{date(r.at)}, {r.paid_from === 'Cash' ? 'from the drawer' : 'from the bank'}{#if r.note}<br />{r.note}{/if}</p>
				</li>
			{/each}
		</ul>
	</section>

	<form bind:this={form} class="panel order-1 xl:order-2" onsubmit={save}>
		<h2>Upload a receipt</h2>
		<label class="field mt-3">Picture of the receipt
			<input id="receipt-picture" class="file-input h-11" type="file" accept="image/*" required onchange={(e) => (file = e.currentTarget.files?.[0] ?? null)} />
		</label>
		{#if preview}<img src={preview} alt="The receipt you chose" class="mt-3 max-h-56 rounded-md" />{/if}
		<label class="field mt-3">What it is for<select id="receipt-kind" class="select" bind:value={kind}>{#each BILLS as b (b)}<option>{b}</option>{/each}</select></label>
		<label class="field mt-3">Amount in pesos<input id="receipt-amount" class="input" type="number" min="1" step="0.01" required bind:value={amount} /></label>
		<label class="field mt-3">Paid from
			<select id="receipt-from" class="select" bind:value={paidFrom}><option value="Cash">Cash drawer</option><option value="Bank">Bank</option></select>
		</label>
		<label class="field mt-3">Note, if needed<input id="receipt-note" class="input" maxlength="80" bind:value={note} /></label>
		<button class="btn btn-secondary mt-4 w-full" disabled={saving}><Upload class="size-5" />{saving ? 'Saving…' : 'Save receipt'}</button>
	</form>
</div>

<dialog bind:this={viewer} class="modal" onclose={() => (open = null)}>
	<div class="modal-box">
		{#if open?.picture}
			<h2 class="num">{open.kind}, {peso(open.amount)}</h2>
			<Picture id={open.picture} alt="{open.kind} receipt from {date(open.at)}" class="mt-4 w-full" />
		{/if}
		<form method="dialog" class="mt-4"><button class="btn w-full">Close</button></form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>Close</button></form>
</dialog>
