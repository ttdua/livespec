<script lang="ts">
  import { plainText } from "#lib/features/references/domain.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { statusText } from "#lib/shared/domain/status-text.ts";
  import type { ChangeBody, TimelineRef } from "../domain.ts";
  import ActionBar from "./ActionBar.svelte";

  interface Props {
    ref: TimelineRef;
    title: string;
    body: Pick<ChangeBody, "projectId" | "status" | "reasons" | "actions">;
    /** `false` shows the chips of the status as their labels. */
    withChips: boolean;
  }

  let { ref, title, body, withChips }: Props = $props();
  let heading = $state<HTMLElement | null>(null);
  const status = $derived(statusText(body));
</script>

<div class="flex flex-col gap-1">
  <h2 bind:this={heading} tabindex="-1" class="text-lg font-medium">{title}</h2>
  <p class="text-sm text-muted-foreground">
    {#if withChips}
      <RichText projectId={body.projectId} text={status} />
    {:else}
      {plainText(status)}
    {/if}
  </p>
</div>
<ActionBar {ref} actions={body.actions} heading={() => heading} />
