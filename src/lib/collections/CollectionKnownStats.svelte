<script lang="ts">
	import { base } from '$app/paths';
	import type { CollectionsDatabase } from './database';
	import type { LibraryCollection } from './library';
	import { computeCollectionKnownStats, type CollectionKnownStats } from '$lib/reader/known-words';

	let { database, collection, onStats }: {
		database: CollectionsDatabase;
		collection: LibraryCollection;
		onStats?: (stats: CollectionKnownStats | undefined) => void;
	} = $props();

	let stats = $state<CollectionKnownStats>();
	let statsError = $state('');
	let loading = $state(false);

	const RADIUS = 40;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

	let primaryPct = $derived(stats ? (stats.occurrenceCoverage ?? stats.uniqueCoverage) : 0);
	let primaryLabel = $derived(stats?.occurrenceCoverage !== undefined ? 'Text coverage' : 'Unique words known');
	let dashOffset = $derived(CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, primaryPct)) / 100));

	$effect(() => {
		const target = collection;
		const connection = database;
		let active = true;
		stats = undefined;
		statsError = '';
		loading = true;
		onStats?.(undefined);
		void computeCollectionKnownStats(connection, target)
			.then((result) => {
				if (active) {
					stats = result;
					onStats?.(result);
				}
			})
			.catch(() => {
				if (active) {
					statsError = 'Could not calculate known-word statistics.';
					onStats?.(undefined);
				}
			})
			.finally(() => {
				if (active) loading = false;
			});
		return () => {
			active = false;
		};
	});
</script>

<section class="stats-card" aria-label="Known word statistics">
	<span class="section-eyebrow">Known words</span>
	{#if loading}
		<p class="muted status-text" role="status">Calculating statistics…</p>
	{:else if statsError}
		<p class="status-text" role="alert">{statsError}</p>
	{:else if stats && stats.knownListSize === 0}
		<div class="stats-empty">
			<p>No known words imported yet. Import a word list from Migaku or Anki to see how much of this media you already know.</p>
			<a class="control" href="{base}/settings/?section=known" data-sveltekit-reload>Import known words</a>
		</div>
	{:else if stats}
		<div class="stats-grid">
			<div class="donut-wrap">
				<svg
					class="donut"
					viewBox="0 0 100 100"
					width="104"
					height="104"
					role="img"
					aria-label={`${primaryLabel}: ${primaryPct.toFixed(1)}%`}
				>
					<circle class="donut-track" cx="50" cy="50" r={RADIUS} />
					<circle
						class="donut-fill"
						cx="50"
						cy="50"
						r={RADIUS}
						stroke-dasharray={CIRCUMFERENCE}
						stroke-dashoffset={dashOffset}
					/>
					<text class="donut-value" x="50" y="47" text-anchor="middle" dominant-baseline="central">
						{primaryPct.toFixed(1)}%
					</text>
					<text class="donut-caption" x="50" y="64" text-anchor="middle">
						{stats.occurrenceCoverage !== undefined ? 'coverage' : 'known'}
					</text>
				</svg>
			</div>

			<div class="metrics">
				<div class="metric-row">
					<div class="metric-head">
						<strong>Unique words</strong>
						<span class="metric-pct">{stats.uniqueCoverage.toFixed(1)}%</span>
					</div>
					<progress value={stats.knownWords} max={Math.max(1, stats.totalWords)} aria-label="Unique words known"></progress>
					<p class="muted metric-detail">
						{stats.knownWords.toLocaleString()} / {stats.totalWords.toLocaleString()} known · {stats.unknownWords.toLocaleString()} unknown
					</p>
				</div>

				{#if stats.occurrenceCoverage !== undefined && stats.totalOccurrences !== undefined && stats.knownOccurrences !== undefined}
					<div class="metric-row">
						<div class="metric-head">
							<strong>Text coverage (occurrences)</strong>
							<span class="metric-pct">{stats.occurrenceCoverage.toFixed(1)}%</span>
						</div>
						<progress value={stats.knownOccurrences} max={Math.max(1, stats.totalOccurrences)} aria-label="Occurrence coverage"></progress>
						<p class="muted metric-detail">
							{stats.knownOccurrences.toLocaleString()} / {stats.totalOccurrences.toLocaleString()} occurrences
						</p>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</section>

<style>
	.stats-card {
		display: grid;
		gap: 14px;
		padding: 16px;
		border: 1px solid var(--border);
		border-radius: var(--panel-radius);
		background: var(--background);
	}
	.section-eyebrow {
		font-size: 0.72rem;
		font-weight: 650;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.status-text {
		margin: 0;
		font-size: 0.875rem;
	}
	.stats-empty {
		display: grid;
		justify-items: start;
		gap: 10px;
	}
	.stats-empty p {
		margin: 0;
		font-size: 0.875rem;
		line-height: 1.5;
	}
	.stats-grid {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 20px;
	}
	.donut-wrap {
		display: flex;
		justify-content: center;
	}
	.donut {
		display: block;
		overflow: visible;
	}
	.donut-track {
		fill: none;
		stroke: var(--track);
		stroke-width: 9;
	}
	.donut-fill {
		fill: none;
		stroke: var(--link);
		stroke-width: 9;
		stroke-linecap: round;
		transform: rotate(-90deg);
		transform-origin: 50px 50px;
		transition: stroke-dashoffset 220ms ease;
	}
	.donut-value {
		fill: var(--text);
		font-size: 18px;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	.donut-caption {
		fill: var(--muted);
		font-size: 9.5px;
	}
	.metrics {
		display: grid;
		gap: 14px;
		min-width: 0;
	}
	.metric-row {
		display: grid;
		gap: 5px;
	}
	.metric-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		font-size: 0.875rem;
	}
	.metric-pct {
		color: var(--link);
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	.metric-row progress {
		width: 100%;
		height: 6px;
	}
	.metric-detail {
		margin: 0;
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
	}
	@media (prefers-reduced-motion: reduce) {
		.donut-fill {
			transition: none;
		}
	}
	@media (max-width: 30rem) {
		.stats-grid {
			grid-template-columns: minmax(0, 1fr);
			gap: 14px;
		}
	}
</style>
