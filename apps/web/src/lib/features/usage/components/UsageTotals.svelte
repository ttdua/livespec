<script lang="ts">
  import type { UsageAggregate } from "@livespec/usage";
  import { formatCost, formatRate } from "../domain/format.ts";
  import type { UsageView } from "../domain/page-state.ts";
  import CostAmount from "./CostAmount.svelte";

  interface Props {
    total: UsageAggregate["total"];
    view: Exclude<UsageView, "breakdown">;
  }

  let { total, view }: Props = $props();
  const number = (n: number) => n.toLocaleString("en-US");
</script>

<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
  {#if view === "cost"}
    <dt>Total cost</dt>
    <dd><CostAmount cost={formatCost(total.cost)} /></dd>
  {:else}
    <dt>Uncached input</dt>
    <dd class="tabular-nums">{number(total.tokens.input)}</dd>
    <dt>Output</dt>
    <dd class="tabular-nums">{number(total.tokens.output)}</dd>
    <dt>Cache read</dt>
    <dd class="tabular-nums">{number(total.tokens.cacheRead)}</dd>
    <dt>Cache write</dt>
    <dd class="tabular-nums">{number(total.tokens.cacheWrite)}</dd>
    <dt>Cache hit rate</dt>
    <dd>{formatRate(total.cacheHitRate)}</dd>
  {/if}
</dl>
