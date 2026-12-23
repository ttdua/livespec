<script lang="ts">
  import { rowMark, unitLineKey, unitLineView, type UnitLine } from "../domain.ts";
  import type { TimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import RowButton from "./RowButton.svelte";
  import UnitStep from "./UnitStep.svelte";

  interface Props {
    panel: TimelinePanel;
    /** Key of the timeline row the line is under. */
    rowKey: string;
    line: UnitLine;
  }

  let { panel, rowKey, line }: Props = $props();
  const uid = $props.id();
  const key = $derived(unitLineKey(rowKey, line.unitId));
  const view = $derived(unitLineView(line));
  const expanded = $derived(panel.isExpanded(key));
</script>

<li>
  <div class="flex flex-wrap items-center gap-x-2 text-sm">
    {#if line.steps.length > 0}
      <RowButton
        id="{uid}-unit"
        title={line.name}
        outcome={view.outcome}
        {expanded}
        controls="{uid}-steps"
        onToggle={() => panel.toggle(key)}
      />
    {:else}
      <span class="inline-flex items-center gap-2 px-1 py-0.5 font-medium">
        <span aria-hidden="true" class="w-3 shrink-0 text-center text-muted-foreground">
          {rowMark(undefined)}
        </span>
        {line.name}
      </span>
    {/if}
    {#if view.steps !== ""}<span class="text-muted-foreground">{view.steps}</span>{/if}
    <span class="text-muted-foreground">{view.state}</span>
  </div>
  {#if expanded && line.steps.length > 0}
    <ol id="{uid}-steps" aria-label="Steps of {line.name}" class="ml-5">
      {#each line.steps as step (step.key)}
        <UnitStep {panel} {step} />
      {/each}
    </ol>
  {/if}
</li>
