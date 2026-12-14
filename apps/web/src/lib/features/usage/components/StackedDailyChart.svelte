<script lang="ts">
  import type { ChartBar, ChartLayout } from "../domain/chart-layout.ts";

  interface Props {
    layout: ChartLayout;
  }

  let { layout }: Props = $props();

  const WIDTH = 640;
  const HEIGHT = 200;
  const GAP = 4;
  const PALETTE = ["#2563eb", "#16a34a", "#d97706", "#9333ea", "#dc2626", "#0891b2", "#64748b"];

  const keys = $derived([...new Set(layout.bars.flatMap((b) => b.segments.map((s) => s.key)))]);
  const colorOf = (key: string) => PALETTE[keys.indexOf(key) % PALETTE.length];
  const barWidth = $derived(
    layout.bars.length === 0 ? 0 : Math.max(2, WIDTH / layout.bars.length - GAP),
  );
  const heightOf = (value: number) => (layout.max === 0 ? 0 : (value / layout.max) * HEIGHT);

  /** Segments stacked from the baseline up, each with its own `y`. */
  const stacked = (segments: ChartBar["segments"]) => {
    let top = HEIGHT;
    return segments.map((s) => {
      const height = heightOf(s.value);
      top -= height;
      return { ...s, height, y: top };
    });
  };
</script>

{#if layout.bars.length === 0}
  <p class="text-muted-foreground">No usage in this window</p>
{:else}
  <svg viewBox="0 0 {WIDTH} {HEIGHT}" class="w-full" role="group" aria-label="Daily usage">
    {#each layout.bars as bar, i (bar.day)}
      <g role="img" aria-label={bar.label} transform="translate({i * (barWidth + GAP)} 0)">
        <title>{bar.label}</title>
        {#each stacked(bar.segments) as segment (segment.key)}
          <rect width={barWidth} y={segment.y} height={segment.height} fill={colorOf(segment.key)}>
            <title>{segment.key}: {segment.text}</title>
          </rect>
        {/each}
        {#if bar.total === 0}
          <rect width={barWidth} y={HEIGHT - 1} height="1" class="fill-muted-foreground" />
        {/if}
      </g>
    {/each}
  </svg>
  <ul class="flex flex-wrap gap-3 text-sm">
    {#each keys as key (key)}
      <li class="flex items-center gap-1">
        <span class="inline-block size-3 rounded-sm" style:background-color={colorOf(key)}></span>
        {key}
      </li>
    {/each}
  </ul>
{/if}
