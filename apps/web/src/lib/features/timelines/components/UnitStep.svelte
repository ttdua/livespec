<script lang="ts">
  import { formatSince } from "#lib/shared/domain/since.ts";
  import { unitStepTitle, type UnitStep } from "../domain.ts";
  import type { TimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import RowButton from "./RowButton.svelte";
  import RowDetail from "./RowDetail.svelte";
  import SessionButton from "./SessionButton.svelte";

  interface Props {
    panel: TimelinePanel;
    step: UnitStep;
  }

  let { panel, step }: Props = $props();
  const uid = $props.id();
  const expanded = $derived(panel.isExpanded(step.key));
</script>

<li>
  <div class="flex flex-wrap items-center gap-x-2 text-sm">
    <RowButton
      id="{uid}-step"
      title={unitStepTitle(step)}
      outcome={step.outcome}
      {expanded}
      controls="{uid}-detail"
      onToggle={() => panel.toggle(step.key)}
    />
    <span class="text-muted-foreground">{step.outcome}</span>
    {#if step.sessionId !== undefined}
      <SessionButton sessionId={step.sessionId} describedBy="{uid}-step" />
    {/if}
    <time datetime={step.at} class="ml-auto text-xs text-muted-foreground">
      {formatSince(step.at, panel.now)}
    </time>
  </div>
  {#if expanded}<RowDetail id="{uid}-detail" {panel} row={step} />{/if}
</li>
