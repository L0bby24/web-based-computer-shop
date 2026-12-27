<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import { all, app, SHOP } from '../../lib/app.svelte';
	import PcForm, { PARTS } from '../../lib/PcForm.svelte';
	import type { Pc } from '../../lib/shop';

	let form: PcForm;
	const pcs = $derived(app.read((db) => all<Pc>(db, 'SELECT * FROM pcs ORDER BY id')));
</script>

<svelte:head><title>PC list | {SHOP}</title></svelte:head>

<div class="flex flex-wrap items-end justify-between gap-4">
	<h1>{pcs.length} PCs in the shop</h1>
	<button class="btn btn-secondary" onclick={() => form.open()}><Plus class="size-5" />Add a PC</button>
</div>

<div class="panel mt-6 overflow-x-auto">
	<table class="table">
		<thead>
			<tr>
				<th>PC</th>
				{#each PARTS as { key, label, Icon } (key)}<th><span class="flex items-center gap-2 whitespace-nowrap"><Icon class="size-4" />{label}</span></th>{/each}
				<th><span class="sr-only">Edit</span></th>
			</tr>
		</thead>
		<tbody>
			{#each pcs as pc (pc.id)}
				<tr>
					<td class="font-semibold whitespace-nowrap">{pc.name}</td>
					{#each PARTS as { key } (key)}<td class="whitespace-nowrap">{pc[key]}</td>{/each}
					<td class="text-right"><button class="btn btn-square btn-ghost" aria-label="Edit {pc.name}" title="Edit {pc.name}" onclick={() => form.open(pc)}><Pencil class="size-4" /></button></td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<PcForm bind:this={form} />
