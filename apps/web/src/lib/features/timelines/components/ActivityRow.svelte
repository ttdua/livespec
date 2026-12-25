<script lang="ts">
  import { plainText } from "#lib/features/references/domain.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { messageTime } from "#lib/shared/domain/message-time.ts";
  import { activityLabel, lineCounts, type ActivityPage } from "../domain.ts";
  import ToolDetail from "./ToolDetail.svelte";

  interface Props {
    projectId: string;
    sessionId: string;
    row: ActivityPage["rows"][number];
  }

  let { projectId, sessionId, row }: Props = $props();
  const uid = $props.id();
  let isOpen = $state(false);
  const label = $derived(activityLabel(row.kind));
</script>

<li class="flex flex-col gap-1 py-2">
  <div class="flex items-center gap-2 text-xs text-muted-foreground">
    {#if label !== undefined}<span class="font-medium">{label}</span>{/if}
    <time datetime={row.at}>{messageTime(row.at)}</time>
  </div>
  {#if row.kind !== "tool-call"}
    <p class="break-words"><RichText {projectId} text={row.text} /></p>
  {:else if row.summary === undefined}
    <p class="break-words whitespace-pre-wrap">{plainText(row.text)}</p>
  {:else}
    <button
      type="button"
      class="flex w-full flex-col rounded-md px-2 py-1 text-left hover:bg-muted"
      data-fold
      aria-expanded={isOpen}
      aria-controls={isOpen ? uid : undefined}
      onclick={() => (isOpen = !isOpen)}
    >
      <span class="break-words">{plainText(row.text)}</span>
      {#each row.summary.files as file, i (i)}
        <span class="font-mono text-xs break-all">{file.path} {lineCounts(file)}</span>
      {/each}
      {#if row.summary.outputBytes > 0}
        <span class="text-xs text-muted-foreground">Output</span>
      {/if}
      {#if row.summary.cut}<span class="text-xs text-muted-foreground">Cut to fit</span>{/if}
    </button>
    {#if isOpen}<ToolDetail id={uid} {sessionId} seq={row.seq} />{/if}
  {/if}
</li>
