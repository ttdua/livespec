<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { useFirstReads } from "../hooks/use-first-reads.svelte.ts";
  import { useTimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import { changeBodySchema } from "../schemas/body.schema.ts";
  import PanelHeader from "./PanelHeader.svelte";
  import Timeline from "./Timeline.svelte";

  let { item, latest }: MainPanelProps = $props();
  const body = $derived(v.parse(changeBodySchema, item.body));
  const panel = useTimelinePanel(
    () => ({ kind: "change", id: item.ref.id }),
    () => body.projectId,
    { version: () => item.version, latest: () => latest },
  );
  const reads = useFirstReads(() => item.ref);
</script>

<div class="flex flex-col gap-4">
  <PanelHeader ref={panel.ref} title={item.title} {body} withChips={reads.ready} />
  {#if reads.ready}
    <Timeline {panel} />
  {:else}
    <p class="text-muted-foreground">Loading…</p>
  {/if}
</div>
