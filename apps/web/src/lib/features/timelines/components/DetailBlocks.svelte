<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import type { DetailBlock } from "../domain.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import ReferenceItem from "./ReferenceItem.svelte";

  interface Props {
    projectId: string;
    label: string;
    blocks: readonly DetailBlock[];
    /** The texts may hold reference chips. */
    chips: boolean;
    live: LiveItem;
  }

  let { projectId, label, blocks, chips, live }: Props = $props();
</script>

<div role="group" aria-label={label} class="flex flex-col gap-1">
  <span class="text-xs font-medium text-muted-foreground">{label}</span>
  {#each blocks as block, i (i)}
    {#if block.kind === "text"}
      <p class="break-words whitespace-pre-wrap">
        {#if chips}<RichText {projectId} text={block.text} />{:else}{block.text}{/if}
      </p>
    {:else if block.kind === "output"}
      {#if block.cut}<p class="text-xs text-muted-foreground">Cut to fit</p>{/if}
      <pre class="rounded-md bg-muted p-2 text-xs break-words whitespace-pre-wrap">{block.text}</pre>
    {:else if block.kind === "list"}
      <ul class="list-disc pl-5">
        {#each block.items as line, n (n)}
          <li class="break-words">{line}</li>
        {/each}
      </ul>
    {:else if block.kind === "references"}
      <ul class="flex flex-wrap items-center gap-2">
        {#each block.items as item, n (n)}
          <li class="max-w-full"><ReferenceItem {projectId} {item} {live} /></li>
        {/each}
      </ul>
    {:else}
      <p class="text-muted-foreground">Replaced by a later iteration</p>
    {/if}
  {:else}
    <p class="text-muted-foreground">None</p>
  {/each}
</div>
