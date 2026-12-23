<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import { statusText } from "#lib/shared/domain/status-text.ts";
  import type { ChangeBody, TimelineRef } from "../domain.ts";
  import ActionBar from "./ActionBar.svelte";

  interface Props {
    ref: TimelineRef;
    title: string;
    body: Pick<ChangeBody, "projectId" | "status" | "reasons" | "actions">;
  }

  let { ref, title, body }: Props = $props();
  let heading = $state<HTMLElement | null>(null);
</script>

<div class="flex flex-col gap-1">
  <h2 bind:this={heading} tabindex="-1" class="text-lg font-medium">{title}</h2>
  <p class="text-sm text-muted-foreground">
    <RichText projectId={body.projectId} text={statusText(body)} />
  </p>
</div>
<ActionBar {ref} actions={body.actions} heading={() => heading} />
