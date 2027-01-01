<script lang="ts">
  import type { TextDiff } from "../domain/text-diff.ts";
  import RichText from "./RichText.svelte";

  interface Props {
    diff: TextDiff;
    /** Shows the reference chips of the project; without it the text stays as written. */
    projectId?: string;
  }

  let { diff, projectId }: Props = $props();
</script>

{#snippet words(text: string)}
  {#if projectId === undefined}{text}{:else}<RichText {projectId} {text} />{/if}
{/snippet}

<span class="break-words whitespace-pre-wrap">
  {#each diff as part, i (i)}
    {#if part.kind === "added"}<ins class="bg-emerald-500/20 underline"
        ><span class="sr-only">added&nbsp;</span>{@render words(part.text)}</ins
      >{:else if part.kind === "removed"}<del class="bg-destructive/15 line-through"
        ><span class="sr-only">removed&nbsp;</span>{@render words(part.text)}</del
      >{:else}{@render words(part.text)}{/if}
  {/each}
</span>
