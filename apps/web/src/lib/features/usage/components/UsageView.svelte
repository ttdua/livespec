<script lang="ts">
  import { layoutChart } from "../domain/chart-layout.ts";
  import type { UsagePage } from "../hooks/use-usage-page.svelte.ts";
  import BreakdownTable from "./BreakdownTable.svelte";
  import StackedDailyChart from "./StackedDailyChart.svelte";
  import UsageTotals from "./UsageTotals.svelte";

  interface Props {
    page: UsagePage;
  }

  let { page }: Props = $props();
  const view = $derived(page.state.view === "breakdown" ? undefined : page.state.view);
</script>

{#if page.state.view === "breakdown"}
  <BreakdownTable
    aggregate={await page.breakdown}
    by={page.state.by}
    onby={(by) => page.select({ by })}
  />
{:else}
  {#if view !== undefined}
    <div class="flex flex-col gap-4">
      <StackedDailyChart layout={layoutChart((await page.costs).rows, view)} />
      <UsageTotals total={(await page.costs).total} {view} />
    </div>
  {/if}
{/if}
