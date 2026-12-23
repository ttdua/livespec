<script lang="ts">
  import * as v from "valibot";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { statusText } from "#lib/shared/domain/status-text.ts";
  import { useTimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import { changeBodySchema } from "../schemas/body.schema.ts";
  import ActionBar from "./ActionBar.svelte";
  import Timeline from "./Timeline.svelte";

  let { item, latest }: MainPanelProps = $props();
  const body = $derived(v.parse(changeBodySchema, item.body));
  const panel = useTimelinePanel(
    () => ({ kind: "change", id: item.ref.id }),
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
  <Timeline {panel} />
</div>
