<script lang="ts">
  import { formatCost, formatRate } from "../domain/format.ts";
  import { useChangeCost } from "../hooks/use-change-cost.svelte.ts";
  import CostAmount from "./CostAmount.svelte";

  interface Props {
    projectId: string;
    changeId: string;
  }

  let { projectId, changeId }: Props = $props();
  const view = useChangeCost(() => ({ projectId, changeId }));
</script>

<section aria-labelledby="cost-group-{changeId}" class="flex flex-col gap-2 text-sm">
  <h3 id="cost-group-{changeId}" class="font-medium">Cost</h3>
  <svelte:boundary>
    {const cost = await view.cost}
    {const breakdown = await view.breakdown}
    {#if cost.status === "ok"}
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt>Total so far</dt>
        <dd><CostAmount cost={formatCost(cost.cost)} /></dd>
        <dt>Cache hit rate</dt>
        <dd>{formatRate(cost.cacheHitRate)}</dd>
      </dl>
    {:else}
      <p class="text-muted-foreground">No data</p>
    {/if}
    <div>
      <h4 class="font-medium">Per phase</h4>
      <ul>
        {#each breakdown.perPhase as phase (phase.phaseKind)}
          <li>{phase.phaseKind ?? "None"}: <CostAmount cost={formatCost(phase.cost)} /></li>
        {:else}
          <li class="text-muted-foreground">No data</li>
        {/each}
      </ul>
    </div>
    <div>
      <h4 class="font-medium">Per unit</h4>
      <ul>
        {#each breakdown.perUnit as unit (unit.unitId)}
          <li>{unit.unitId}: <CostAmount cost={formatCost(unit.cost)} /></li>
        {:else}
          <li class="text-muted-foreground">No data</li>
        {/each}
      </ul>
    </div>
    {#snippet pending()}<p class="text-muted-foreground">Loading…</p>{/snippet}
    {#snippet failed()}<p role="alert" class="text-destructive">Cost unavailable</p>{/snippet}
  </svelte:boundary>
</section>
