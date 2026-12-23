<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { useTimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import { shapingBodySchema } from "../schemas/body.schema.ts";
  import PanelHeader from "./PanelHeader.svelte";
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
  <PanelHeader ref={panel.ref} title={item.title} {body} />
  {#if body.outcome !== undefined}
    <ShapingOutcome projectId={body.projectId} outcome={body.outcome} live={panel.live} />
  {/if}
  <Timeline {panel} />
  <ShapingFindings projectId={body.projectId} findings={body.findings} />
  <ShapingThread projectId={body.projectId} shapingId={item.ref.id} live={panel.live} />
</div>
