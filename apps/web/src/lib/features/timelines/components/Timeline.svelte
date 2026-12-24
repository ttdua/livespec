<script lang="ts">
  import type { TimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import TimelineRow from "./TimelineRow.svelte";

  interface Props {
    panel: TimelinePanel;
  }

  let { panel }: Props = $props();
  const { view } = $derived(panel);
</script>

<section class="flex flex-col gap-1">
  <h3 class="text-sm font-medium">Timeline</h3>
  {#if view !== undefined}
    <ol aria-label="Timeline">
      {#each view.rows as row (row.key)}
        <TimelineRow {panel} {row} />
      {/each}
      {#each view.expected as phase (phase.phaseId)}
        <li class="flex items-center gap-2 px-1 py-1 text-sm text-muted-foreground">
          <span aria-hidden="true" class="w-3 shrink-0 text-center">┄</span>
          <span>{phase.label}</span>
          <span class="ml-auto text-xs">expected</span>
        </li>
      {/each}
    </ol>
  {:else if panel.failed}
    <p role="alert" class="text-sm text-destructive">Timeline unavailable</p>
  {:else}
    <p class="text-sm text-muted-foreground">Loading…</p>
  {/if}
</section>
