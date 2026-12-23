<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { sessionBodySchema } from "../schemas/body.schema.ts";
  import Activity from "./Activity.svelte";
  import SessionHeader from "./SessionHeader.svelte";
  import SessionInputs from "./SessionInputs.svelte";

  let { item, latest }: MainPanelProps = $props();
  const body = $derived(v.parse(sessionBodySchema, item.body));
  const live = { version: () => item.version, latest: () => latest };
</script>

<div class="flex min-h-0 flex-1 flex-col">
  <SessionHeader sessionId={item.ref.id} title={item.title} {body} />
  <Activity projectId={body.projectId} sessionId={item.ref.id} {live} />
  <SessionInputs projectId={body.projectId} sessionId={item.ref.id} {live} />
</div>
