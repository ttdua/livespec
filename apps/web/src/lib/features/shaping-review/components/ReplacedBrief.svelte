<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";

  interface Props {
    projectId: string;
    /** The text stored with the review. */
    briefing: readonly string[];
  }

  let { projectId, briefing }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
  <h3 id={uid} class="font-medium">Brief as it was reviewed</h3>
  {#each briefing as entry, i (i)}
    <p class="break-words whitespace-pre-wrap"><RichText {projectId} text={entry} /></p>
  {/each}
</section>
