<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { requirementBodySchema } from "../schemas/spec-body.schema.ts";
  import BadgeList from "./BadgeList.svelte";
  import HistoryList from "./HistoryList.svelte";

  let { item }: MainPanelProps = $props();
  const body = $derived(v.parse(requirementBodySchema, item.body));
</script>

<div class="flex flex-col gap-4">
  <h2 class="text-lg font-medium">{item.title}</h2>
  <div class="flex flex-wrap gap-2"><BadgeList badges={body.badges} /></div>
  <p class="whitespace-pre-wrap">{body.text}</p>
  {#each body.scenarios as scenario (scenario.name)}
    <section class="flex flex-col gap-1">
      <h3 class="text-sm font-medium">{scenario.name}</h3>
      <ul class="text-sm">
        {#each scenario.when as line, n (n)}
          <li><span class="font-medium">{n === 0 ? "WHEN" : "AND"}</span> {line}</li>
        {/each}
        {#each scenario.then as line, n (n)}
          <li><span class="font-medium">{n === 0 ? "THEN" : "AND"}</span> {line}</li>
        {/each}
      </ul>
    </section>
  {/each}
  <HistoryList history={body.history} />
</div>
