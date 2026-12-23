<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import { keyed, keyedReferences, type DetailBlock } from "../domain.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import ReferenceItem from "./ReferenceItem.svelte";

  interface Props {
    projectId: string;
    label: string;
    blocks: readonly DetailBlock[];
    live: LiveItem;
  }

  let { projectId, label, blocks, live }: Props = $props();
</script>

{#snippet content(block: DetailBlock)}
  {#if block.kind === "text"}
    <p class="break-words"><RichText {projectId} text={block.text} /></p>
  {:else if block.kind === "output"}
    {#if block.cut}<p class="text-xs text-muted-foreground">Cut to fit</p>{/if}
    <pre class="rounded-md bg-muted p-2 text-xs break-words whitespace-pre-wrap">{block.text}</pre>
  {:else if block.kind === "list"}
    <ul class="list-disc pl-5">
      {#each keyed(block.items, (text) => text) as line (line.key)}
        <li class="break-words"><RichText {projectId} text={line.item} /></li>
      {/each}
    </ul>
  {:else if block.kind === "references"}
    <ul class="flex flex-wrap items-center gap-2">
      {#each keyedReferences(block.items) as reference (reference.key)}
        <li class="max-w-full"><ReferenceItem {projectId} item={reference.item} {live} /></li>
      {/each}
    </ul>
  {:else}
    <p class="text-muted-foreground">Replaced by a later iteration</p>
  {/if}
{/snippet}

<div role="group" aria-label={label} class="flex flex-col gap-1">
  <span class="text-xs font-medium text-muted-foreground">{label}</span>
  {#each keyed(blocks, (b) => b.kind) as entry (entry.key)}
    {@render content(entry.item)}
  {:else}
    <p class="text-muted-foreground">None</p>
  {/each}
</div>
