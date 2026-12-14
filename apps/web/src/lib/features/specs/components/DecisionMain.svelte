<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { decisionBodySchema } from "../schemas/spec-body.schema.ts";
  import BadgeList from "./BadgeList.svelte";
  import HistoryList from "./HistoryList.svelte";

  let { item }: MainPanelProps = $props();
  const body = $derived(v.parse(decisionBodySchema, item.body));
</script>

<div class="flex flex-col gap-4">
  <h2 class="text-lg font-medium">{item.title}</h2>
  <div class="flex flex-wrap gap-2">
    <BadgeList badges={body.badges} />
  </div>
  <p class="text-sm text-muted-foreground">{body.status}</p>
  <p class="whitespace-pre-wrap">{body.body}</p>
  <HistoryList history={body.history} />
</div>
