<script lang="ts">
	import { base } from '$app/paths';
	import { prepareCover } from './cover-image';
	import { storageError, type Collection, type CollectionsDatabase } from './database';
	import { deleteCollection, renameCollection, setCover } from './management';

	let { database, collections, onChange }: {
		database: CollectionsDatabase;
		collections: Collection[];
		onChange: (id: string, collection?: Collection) => void;
	} = $props();

	let selectedId = $state<string>();
	let selected = $derived(collections.find((collection) => collection.id === selectedId));
	let coverId = $derived(selected?.hasCover ? selected.id : undefined);
	let coverRevision = $derived(selected?.coverRevision);
	let title = $state('');
	let coverUrl = $state('');
	let recentCover = $state.raw<{ id: string; revision: number | undefined; blob: Blob }>();
	let confirmDeletion = $state(false);
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');

	$effect(() => {
		const id = coverId;
		const revision = coverRevision;
		const connection = database;
		coverUrl = '';
		if (!id) return;
		if (recentCover?.id === id && recentCover.revision === revision) {
			const url = URL.createObjectURL(recentCover.blob);
			coverUrl = url;
			return () => URL.revokeObjectURL(url);
		}
		let active = true;
		let url: string | undefined;
		void connection.get('covers', id).then((record) => {
			if (active && record) {
				url = URL.createObjectURL(record.blob);
				coverUrl = url;
			}
		}).catch(() => { if (active) error = 'Could not load the saved cover.'; });
		return () => {
			active = false;
			if (url) URL.revokeObjectURL(url);
		};
	});

	function toggle(collection: Collection) {
		selectedId = selectedId === collection.id ? undefined : collection.id;
		title = collection.title;
		confirmDeletion = false;
		error = '';
		notice = '';
	}

	async function manage(
		change: (id: string) => Promise<Collection | void>,
		failure: string | ((cause: unknown) => string),
		success = ''
	) {
		if (!selected || busy) return;
		const id = selected.id;
		busy = true;
		error = '';
		notice = '';
		try {
			const saved = await change(id);
			if (!saved?.hasCover && recentCover?.id === id) recentCover = undefined;
			onChange(id, saved || undefined);
			notice = success;
		} catch (cause) {
			error = storageError(cause, typeof failure === 'string' ? failure : failure(cause));
		} finally {
			busy = false;
		}
	}

	function saveTitle() {
		if (!title.trim()) {
			error = 'Enter a collection title.';
			return;
		}
		void manage((id) => renameCollection(database, id, title), 'Could not rename the collection.', 'Title saved.');
	}

	function chooseCover(file: File) {
		let prepared = false;
		void manage(async (id) => {
			const image = await prepareCover(file);
			prepared = true;
			const saved = await setCover(database, id, image);
			recentCover = { id, revision: saved.coverRevision, blob: image.blob };
			return saved;
		}, (cause) => !prepared && cause instanceof Error ? cause.message : 'Could not save the cover.', 'Cover saved.');
	}
</script>

<ul class="collections" data-sveltekit-reload>
	{#each collections as collection (collection.id)}
		<li>
			<div class="collection-row">
				<a href="{base}/reader/?{new URLSearchParams({ id: collection.id })}">{collection.title}</a>
				<small>{collection.counts.sentence} sentences · {collection.counts.vocabulary} words</small>
				<button type="button" aria-label="Manage {collection.title}" aria-expanded={selectedId === collection.id} disabled={busy} onclick={() => toggle(collection)}>Manage</button>
			</div>
			{#if selectedId === collection.id}
				<div class="manage-panel">
					<form onsubmit={(event) => { event.preventDefault(); saveTitle(); }}>
						<label for="collection-title">Collection title</label>
						<div class="actions">
							<input id="collection-title" bind:value={title} disabled={busy} required />
							<button type="submit" disabled={busy}>Save title</button>
						</div>
					</form>
					<div class="cover">
						{#if coverUrl}<img src={coverUrl} alt="Custom cover preview" />{/if}
						<label for="collection-cover">Custom cover</label>
						<div class="actions">
							<input id="collection-cover" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onchange={(event) => {
								const file = event.currentTarget.files?.[0];
								event.currentTarget.value = '';
								if (file) chooseCover(file);
							}} />
							{#if collection.hasCover}
								<button type="button" disabled={busy} onclick={() => manage((id) => setCover(database, id), 'Could not remove the cover.', 'Cover removed.')}>Remove cover</button>
							{/if}
						</div>
					</div>
					{#if confirmDeletion}
						<p>Permanently delete <strong>{collection.title}</strong> and its saved reading positions from this browser?</p>
						<div class="actions">
							<button type="button" disabled={busy} onclick={() => (confirmDeletion = false)}>Cancel deletion</button>
							<button type="button" disabled={busy} onclick={() => manage((id) => deleteCollection(database, id), 'Could not delete the collection.')}>Permanently delete</button>
						</div>
					{:else}
						<button type="button" disabled={busy} onclick={() => (confirmDeletion = true)}>Delete collection</button>
					{/if}
					{#if error}<p role="alert">{error}</p>{/if}
					{#if notice}<p role="status">{notice}</p>{/if}
				</div>
			{/if}
		</li>
	{/each}
</ul>

<style>
	.collections { padding: 0; list-style: none; }
	.collection-row, .actions { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0.35rem 0.7rem; }
	.collection-row { padding-block: 0.45rem; }
	.collection-row a { overflow-wrap: anywhere; }
	.manage-panel { display: grid; gap: 0.75rem; border: 1px solid var(--border); border-radius: 4px; padding: 0.75rem; }
	.manage-panel > button { justify-self: start; }
	.manage-panel label { display: block; }
	.manage-panel input { max-width: 100%; }
	.cover img { display: block; width: auto; height: auto; max-width: 5rem; max-height: 7.5rem; margin-bottom: 0.35rem; }
</style>
