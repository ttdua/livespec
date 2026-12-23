<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import type { ShapingOutcomeView } from "../domain.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import ReferenceItem from "./ReferenceItem.svelte";

  interface Props {
    projectId: string;
    outcome: ShapingOutcomeView;
    live: LiveItem;
  }

  let { projectId, outcome, live }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-1 text-sm">
  <h3 id={uid} class="font-medium">Outcome</h3>
  {#if outcome.kind === "approved"}
    <p>Approved</p>
    {#if outcome.changes.length > 0}
      <ul class="flex flex-wrap gap-2">
        {#each outcome.changes as change, i (i)}
          <li class="max-w-full"><ReferenceItem {projectId} item={change} {live} /></li>
        {/each}
      </ul>
    {/if}
    {#if outcome.noChangeReason !== undefined}
      <p class="break-words whitespace-pre-wrap">{outcome.noChangeReason}</p>
    {/if}
  {:else}
    <p>Declined</p>
    <p class="break-words"><RichText {projectId} text={outcome.reason} /></p>
  {/if}
</section>
