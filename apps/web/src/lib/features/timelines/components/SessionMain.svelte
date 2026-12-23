<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { useActivity } from "../hooks/use-activity.svelte.ts";
  import { useFirstReads } from "../hooks/use-first-reads.svelte.ts";
  import { useSessionInputs } from "../hooks/use-session-inputs.svelte.ts";
  import { sessionBodySchema } from "../schemas/body.schema.ts";
  import Activity from "./Activity.svelte";
  import SessionHeader from "./SessionHeader.svelte";
  import SessionInputs from "./SessionInputs.svelte";

  let { item, latest }: MainPanelProps = $props();
  const body = $derived(v.parse(sessionBodySchema, item.body));
  const live = { version: () => item.version, latest: () => latest };
  // Read from the mount on: a read first made once shown would be made a second time.
  const activity = useActivity(() => item.ref.id, live);
  const inputs = useSessionInputs(() => item.ref.id, live);
  const reads = useFirstReads(() => item.ref);
</script>

<div class="flex min-h-0 flex-1 flex-col">
  <SessionHeader sessionId={item.ref.id} title={item.title} {body} />
  {#if reads.ready}
    <Activity projectId={body.projectId} sessionId={item.ref.id} {activity} />
    <SessionInputs projectId={body.projectId} read={inputs} />
  {:else}
    <p class="p-4 text-sm text-muted-foreground">Loading…</p>
  {/if}
</div>
