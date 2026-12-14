<script lang="ts">
  import type { UsageAggregate } from "@livespec/usage";
  import { formatCost, formatRate } from "../domain/format.ts";
  import { BREAKDOWN_DIMENSIONS, type BreakdownDimension } from "../domain/page-state.ts";
  import CostAmount from "./CostAmount.svelte";

  interface Props {
    aggregate: UsageAggregate;
    by: BreakdownDimension;
    onby: (by: BreakdownDimension) => void;
  }

  let { aggregate, by, onby }: Props = $props();
  const id = $props.id();
  const number = (n: number) => n.toLocaleString("en-US");
  const parseDimension = (raw: string) => BREAKDOWN_DIMENSIONS.find((d) => d === raw);
</script>

<div class="flex flex-col gap-3">
  <label for="{id}-by" class="text-sm">Break down by</label>
  <select
    id="{id}-by"
    class="border-input bg-background h-8 w-40 rounded-lg border px-2 text-sm"
    value={by}
    onchange={(e) => {
      const next = parseDimension(e.currentTarget.value);
      if (next !== undefined) onby(next);
    }}
  >
    {#each BREAKDOWN_DIMENSIONS as dimension (dimension)}
      <option value={dimension}>{dimension}</option>
    {/each}
  </select>

  <table class="w-full text-left text-sm">
    <caption class="sr-only">Usage by {by}</caption>
    <thead>
      <tr>
        <th scope="col">{by}</th>
        <th scope="col">Cost</th>
        <th scope="col">Uncached input</th>
        <th scope="col">Output</th>
        <th scope="col">Cache read</th>
        <th scope="col">Cache write</th>
        <th scope="col">Records</th>
        <th scope="col">Cache hit rate</th>
      </tr>
    </thead>
    <tbody>
      {#each aggregate.rows as row (row.key)}
        <tr>
          <th scope="row">{row.key ?? "None"}</th>
          <td><CostAmount cost={formatCost(row.cost)} /></td>
          <td class="tabular-nums">{number(row.tokens.input)}</td>
          <td class="tabular-nums">{number(row.tokens.output)}</td>
          <td class="tabular-nums">{number(row.tokens.cacheRead)}</td>
          <td class="tabular-nums">{number(row.tokens.cacheWrite)}</td>
          <td class="tabular-nums">{row.records}</td>
          <td>{formatRate(row.cacheHitRate)}</td>
        </tr>
      {/each}
    </tbody>
    <tfoot>
      <tr class="font-medium">
        <th scope="row">Total</th>
        <td><CostAmount cost={formatCost(aggregate.total.cost)} /></td>
        <td class="tabular-nums">{number(aggregate.total.tokens.input)}</td>
        <td class="tabular-nums">{number(aggregate.total.tokens.output)}</td>
        <td class="tabular-nums">{number(aggregate.total.tokens.cacheRead)}</td>
        <td class="tabular-nums">{number(aggregate.total.tokens.cacheWrite)}</td>
        <td class="tabular-nums">{aggregate.total.records}</td>
        <td>{formatRate(aggregate.total.cacheHitRate)}</td>
      </tr>
    </tfoot>
  </table>
</div>
