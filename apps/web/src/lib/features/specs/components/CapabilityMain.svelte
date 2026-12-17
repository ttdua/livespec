<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { capabilityBodySchema } from "../schemas/spec-body.schema.ts";
  import { specProjectId } from "#lib/features/references/domain.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import BadgeList from "./BadgeList.svelte";
  import HistoryList from "./HistoryList.svelte";

  let { item }: MainPanelProps = $props();
  const projectId = $derived(specProjectId(item.ref.id));
  const body = $derived(v.parse(capabilityBodySchema, item.body));
</script>

<div class="flex flex-col gap-4">
  <h2 class="text-lg font-medium">{item.title}</h2>
  <div class="flex flex-wrap gap-2"><BadgeList badges={body.badges} /></div>
  <p><RichText {projectId} text={body.purpose} /></p>
  {#if body.paths.length > 0}
    <ul class="text-sm text-muted-foreground">
      {#each body.paths as path (path)}
        <li><code>{path}</code></li>
      {/each}
    </ul>
  {/if}
  <HistoryList history={body.history} />
</div>
