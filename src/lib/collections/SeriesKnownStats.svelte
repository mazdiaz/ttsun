<script lang="ts">
	import { base } from '$app/paths';
	import type { CollectionsDatabase } from './database';
	import type { LibraryCollection } from './library';
	import { computeCollectionsKnownStats, type CollectionKnownStats } from '$lib/reader/known-words';

	let { database, collections }: {
		database: CollectionsDatabase;
		collections: readonly LibraryCollection[];
	} = $props();

	let stats = $state<CollectionKnownStats>();
	let statsError = $state('');
	let loading = $state(false);

	const RADIUS = 32;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

	let primaryPct = $derived(stats ? (stats.occurrenceCoverage ?? stats.uniqueCoverage) : 0);
	let primaryLabel = $derived(stats?.occurrenceCoverage !== undefined ? 'Series text coverage' : 'Series unique words known');
	let dashOffset = $derived(CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, primaryPct)) / 100));

	$effect(() => {
		const target = collections;
		const connection = database;
		if (!target.length) {
			stats = undefined;
			statsError = '';
			loading = false;
			return;
		}
		let active = true;
		stats = undefined;
		statsError = '';
		loading = true;
		void computeCollectionsKnownStats(connection, target)
			.then((result) => {
				if (active) stats = result;
			})
			.catch(() => {
				if (active) statsError = 'Could not calculate series statistics.';
			})
			.finally(() => {
				if (active) loading = false;
			});
		return () => {
			active = false;
		};
	});
</script>

<section class="series-stats" aria-label="Series known word statistics">
	{#if loading}
		<p class="muted" role="status">Calculating series statistics…</p>
	{:else if statsError}
		<p role="alert">{statsError}</p>
	{:else if stats && stats.knownListSize === 0}
		<p class="muted empty-note">
			No known words imported yet. <a href="{base}/settings/?section=known" data-sveltekit-reload>Import known words</a> to track series coverage.
		</p>
	{:else if stats}
		<div class="stats-layout">
			<svg
				class="donut"
				viewBox="0 0 76 76"
				width="76"
				height="76"
				role="img"
				aria-label={`${primaryLabel}: ${primaryPct.toFixed(1)}%`}
			>
				<circle class="donut-track" cx="38" cy="38" r={RADIUS} />
				<circle
					class="donut-fill"
					cx="38"
					cy="38"
					r={RADIUS}
					stroke-dasharray={CIRCUMFERENCE}
					stroke-dashoffset={dashOffset}
				/>
				<text class="donut-value" x="38" y="36" text-anchor="middle" dominant-baseline="central">
					{primaryPct.toFixed(1)}%
				</text>
				<text class="donut-caption" x="38" y="50" text-anchor="middle">
					{stats.occurrenceCoverage !== undefined ? 'coverage' : 'known'}
				</text>
			</svg>

			<div class="bars">
				<div class="stat-row">
					<div class="stat-label">
						<strong>Unique words</strong>
						<span class="stat-pct">{stats.uniqueCoverage.toFixed(1)}%</span>
					</div>
					<progress value={stats.knownWords} max={Math.max(1, stats.totalWords)} aria-label="Series unique words known"></progress>
					<p class="muted stat-detail">
						{stats.knownWords.toLocaleString()} / {stats.totalWords.toLocaleString()} known · {stats.unknownWords.toLocaleString()} unknown
					</p>
				</div>

				{#if stats.occurrenceCoverage !== undefined && stats.totalOccurrences !== undefined && stats.knownOccurrences !== undefined}
					<div class="stat-row">
						<div class="stat-label">
							<strong>Text coverage (occurrences)</strong>
							<span class="stat-pct">{stats.occurrenceCoverage.toFixed(1)}%</span>
						</div>
						<progress value={stats.knownOccurrences} max={Math.max(1, stats.totalOccurrences)} aria-label="Series occurrence coverage"></progress>
						<p class="muted stat-detail">
							{stats.knownOccurrences.toLocaleString()} / {stats.totalOccurrences.toLocaleString()} occurrences
						</p>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</section>

<style>
	.series-stats {
		min-width: 0;
		max-width: 34rem;
		margin-top: 2px;
	}
	.series-stats p {
		margin: 0;
		font-size: 0.8125rem;
		line-height: 1.45;
	}
	.stats-layout {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 18px;
	}
	.donut {
		display: block;
		flex: 0 0 auto;
		overflow: visible;
	}
	.donut-track {
		fill: none;
		stroke: var(--track);
		stroke-width: 7;
	}
	.donut-fill {
		fill: none;
		stroke: var(--link);
		stroke-width: 7;
		stroke-linecap: round;
		transform: rotate(-90deg);
		transform-origin: 38px 38px;
		transition: stroke-dashoffset 220ms ease;
	}
	.donut-value {
		fill: var(--text);
		font-size: 13px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.donut-caption {
		fill: var(--muted);
		font-size: 8.5px;
	}
	.bars {
		display: grid;
		gap: 8px;
		flex: 1 1 12rem;
		min-width: 0;
	}
	.stat-row {
		display: grid;
		gap: 4px;
	}
	.stat-label {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		font-size: 0.8125rem;
	}
	.stat-pct {
		color: var(--link);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.stat-row progress {
		width: 100%;
		height: 6px;
	}
	.stat-detail {
		font-variant-numeric: tabular-nums;
	}
	@media (prefers-reduced-motion: reduce) {
		.donut-fill {
			transition: none;
		}
	}
	@media (max-width: 30rem) {
		.stats-layout {
			gap: 10px 14px;
		}
		.bars {
			flex-basis: 100%;
		}
	}
</style>
