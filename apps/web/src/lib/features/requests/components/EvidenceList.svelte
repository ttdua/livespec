<script lang="ts">
  import { formatReference } from "@livespec/references";
  import type { LiveItem } from "#lib/features/dialogs/index.ts";
  import type { ShownEvidence } from "../domain.ts";
  import ShownItem from "./ShownItem.svelte";

  interface Props {
    projectId: string;
    evidence: readonly ShownEvidence[];
    live: LiveItem;
    /** Accessible name of the list. */
    label: string;
  }

  let { projectId, evidence, live, label }: Props = $props();
</script>

<ul aria-label={label} class="flex flex-wrap items-center gap-1">
  {#each evidence as item, i (`${i}:${"sessionId" in item ? item.sessionId : formatReference(item.reference)}`)}
    <li class="max-w-full"><ShownItem {projectId} {item} {live} /></li>
  {/each}
</ul>
