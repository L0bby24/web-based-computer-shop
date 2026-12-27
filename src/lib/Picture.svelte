<script lang="ts">
	import { app } from './app.svelte';

	let { id, alt, class: style = '' }: { id: string; alt: string; class?: string } = $props();
	let url = $state('');
	let missing = $state(false);

	$effect(() => {
		let made = '';
		let gone = false;
		missing = false;
		app.picture(id)
			.then((blob) => {
				if (gone) return;
				if (!blob) return void (missing = true);
				url = made = URL.createObjectURL(blob);
			})
			.catch(() => (missing = true));
		return () => {
			gone = true;
			if (made) URL.revokeObjectURL(made);
		};
	});
</script>

{#if url}<img src={url} {alt} class={style} />{:else if missing}<span class="p-3">Picture not found</span>{/if}
