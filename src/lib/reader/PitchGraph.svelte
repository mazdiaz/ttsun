<script lang="ts">
	import { pitchPatterns, highPitch } from '$lib/collections/pronunciation';
	let { reading, positions }: {reading:string;positions:string} = $props();
	let data = $derived(pitchPatterns(reading,positions));
	const step = 28, left = 18;
	let width = $derived(left * 2 + data.mora.length * step);
	const y = (position:number,index:number) => highPitch(position,index) ? 10 : 29;
	function points(position:number,mora:string[]) {
		return Array.from({length:mora.length+1},(_,i)=>`${left+i*step},${y(position,i)}`).join(' ');
	}
</script>

{#if data.positions.length}
	<div class="pitch-patterns" role="group" aria-label="Pitch accent patterns">
		{#each data.positions as position (position)}
			<div class="pitch-row">
				<div class="pitch-scroll">
					<div class="pitch-diagram" style:width={`${width}px`}>
					<svg class="pitch-graph" role="img" aria-label={`${reading}, pitch accent ${position}, ${position === 0 ? 'no downstep' : 'downstep after mora '+position}`} data-position={position} viewBox={`0 0 ${width} 52`} width={width} height="52">
						<polyline points={points(position,data.mora)} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
						{#each data.mora as mora,i}
							<circle cx={left+i*step} cy={y(position,i)} r="3" fill="currentColor"/>
						{/each}
						<circle class="particle" cx={left+data.mora.length*step} cy={y(position,data.mora.length)} r="3" stroke="currentColor" stroke-width="1.5"/>
					</svg>
					<!-- Display-only kana are attributes, not text nodes a parser can wrap. The SVG accessible name carries the reading. -->
					<div class="pitch-labels" aria-hidden="true" lang="ja">
						{#each data.mora as mora,i}
							<span class="pitch-kana" data-kana={mora} style:left={`${left+i*step-step/2}px`} style:width={`${step}px`}></span>
						{/each}
					</div>
					</div>
				</div>
				<small class="muted" title="Downstep position">[{position}]</small>
			</div>
		{/each}
	</div>
{/if}

<style>
	.pitch-patterns { display:grid; gap:2px; margin:3px 0 6px; min-width:0; max-width:100%; }
	.pitch-row { justify-content:space-between; }
	.pitch-row { display:flex; gap:6px; align-items:center; max-width:100%; min-width:0; }
	.pitch-scroll { min-width:0; overflow-x:auto; }
	.pitch-graph { display:block; flex:none; color:var(--link); }
	.pitch-diagram { position:relative; height:52px; }
	.pitch-labels { position:absolute; inset:0; pointer-events:none; }
	.pitch-kana { position:absolute; top:32px; text-align:center; color:var(--text); font:400 14px/18px var(--reader-font); }
	.pitch-kana::before { content:attr(data-kana); }
	.particle { fill:var(--surface); }
	small { flex:none; font-variant-numeric:tabular-nums; }
</style>
