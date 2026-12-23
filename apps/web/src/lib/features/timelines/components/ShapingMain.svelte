<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { useFirstReads } from "../hooks/use-first-reads.svelte.ts";
  import { useThread } from "../hooks/use-thread.svelte.ts";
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
  const reads = useFirstReads(() => item.ref);
  const thread = useThread(() => item.ref.id, panel.live);
</script>

<div class="flex flex-col gap-4">
  <PanelHeader ref={panel.ref} title={item.title} {body} withChips={reads.ready} />
  {#if reads.ready}
    {#if body.outcome !== undefined}
      <ShapingOutcome projectId={body.projectId} outcome={body.outcome} live={panel.live} />
    {/if}
    <Timeline {panel} />
    <ShapingFindings projectId={body.projectId} findings={body.findings} />
    <ShapingThread projectId={body.projectId} {thread} />
  {:else}
    <p class="text-muted-foreground">Loading…</p>
  {/if}
</div>
