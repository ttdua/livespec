<script lang="ts">
  import { formatCost } from "../domain/format.ts";
  import { useChangeCost } from "../hooks/use-change-cost.svelte.ts";
  import CostAmount from "./CostAmount.svelte";

  interface Props {
    projectId: string;
    changeId: string;
  }

  let { projectId, changeId }: Props = $props();
  const view = useChangeCost(() => ({ projectId, changeId }));
</script>

<svelte:boundary>
  {const cost = await view.cost}
  {#if cost.status === "ok"}
    <CostAmount cost={formatCost(cost.cost)} />
  {:else}
    <span class="text-muted-foreground">No data</span>
  {/if}
  {#snippet pending()}<span class="text-muted-foreground">…</span>{/snippet}
  {#snippet failed()}<span class="text-muted-foreground">No data</span>{/snippet}
</svelte:boundary>
