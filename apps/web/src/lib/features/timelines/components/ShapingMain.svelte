<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { statusText } from "#lib/shared/domain/status-text.ts";
  import { useTimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import { shapingBodySchema } from "../schemas/body.schema.ts";
  import ActionBar from "./ActionBar.svelte";
  import ShapingFindings from "./ShapingFindings.svelte";
  import ShapingOutcome from "./ShapingOutcome.svelte";
  import ShapingThread from "./ShapingThread.svelte";
  import Timeline from "./Timeline.svelte";

  let { item, latest }: MainPanelProps = $props();
  const body = $derived(v.parse(shapingBodySchema, item.body));
  const panel = useTimelinePanel(
    () => ({ kind: "shaping", id: item.ref.id }),
    () => body.projectId,
    { version: () => item.version, latest: () => latest },
  );
</script>

<div class="flex flex-col gap-4">
  <div class="flex flex-col gap-1">
    <h2 class="text-lg font-medium">{item.title}</h2>
    <p class="text-sm text-muted-foreground">{statusText(body)}</p>
  </div>
  <ActionBar ref={panel.ref} actions={body.actions} />
  {#if body.outcome !== undefined}
    <ShapingOutcome projectId={body.projectId} outcome={body.outcome} live={panel.live} />
  {/if}
  <Timeline {panel} />
  <ShapingFindings findings={body.findings} />
  <ShapingThread projectId={body.projectId} shapingId={item.ref.id} live={panel.live} />
</div>
