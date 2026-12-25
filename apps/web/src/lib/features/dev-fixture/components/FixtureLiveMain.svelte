<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";

  let { item, latest }: MainPanelProps = $props();

  const value = $derived(v.parse(v.object({ value: v.string() }), item.body).value);
</script>

<h2 class="text-lg font-medium">{item.title}</h2>
<p>value: <span data-testid="value">{value}</span></p>
<p>latest: <span data-testid="latest">{latest}</span></p>
