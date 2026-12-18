<script lang="ts">
  import { textSegments } from "../domain/text-segments.ts";
  import ReferenceChip from "./ReferenceChip.svelte";

  interface Props {
    projectId: string;
    text: string;
  }

  let { projectId, text }: Props = $props();
  const segments = $derived(textSegments(text));
</script>

<span class="whitespace-pre-wrap">
  {#each segments as segment, i (i)}
    {#if segment.kind === "text"}{segment.text}{:else}<ReferenceChip
        {projectId}
        label={segment.label}
        reference={segment.ref}
      />{/if}
  {/each}
</span>
