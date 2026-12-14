<script lang="ts">
  import type { FormattedCost } from "../domain/format.ts";

  interface Props {
    cost: FormattedCost;
  }

  let { cost }: Props = $props();
</script>

<span class="tabular-nums">{cost.amount}</span>
{#if cost.unpriced !== undefined}
  <span class="text-muted-foreground text-xs">{cost.unpriced}</span>
{/if}
