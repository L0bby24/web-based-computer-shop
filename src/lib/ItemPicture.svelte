<script lang="ts">
	import { pictureOf } from './items';
	import { COUNTER_KINDS } from './kinds';
	import Picture from './Picture.svelte';
	import type { Product } from './shop';

	// Shows the uploaded photo, or the drawing that comes with the shop, or an icon.
	let { item, class: style = '' }: { item: Product; class?: string } = $props();
	const drawing = $derived(pictureOf(item.name));
	const Icon = $derived(COUNTER_KINDS.find((k) => k.kind === item.kind)!.Icon);
</script>

<span class="block overflow-hidden bg-base-300 {style}">
	{#if item.picture}<Picture id={item.picture} alt="" class="h-full w-full object-cover" />
	{:else if drawing}<img src={drawing} alt="" width="240" height="180" class="h-full w-full object-cover" />
	{:else}<span class="grid h-full place-items-center"><Icon class="size-2/5" strokeWidth={1.5} /></span>{/if}
</span>
