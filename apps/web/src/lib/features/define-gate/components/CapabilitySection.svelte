<script lang="ts">
  import type { Snippet } from "svelte";
  import { RichText } from "#lib/features/references/index.ts";
  import type { CapabilityGroup } from "../domain.ts";
  import SpecEntryCard from "./SpecEntryCard.svelte";

  interface Props {
    projectId: string;
    group: CapabilityGroup;
    comment: Snippet<[target: string, label: string]>;
  }

  let { projectId, group, comment }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2">
  <h4 id={uid} class="font-medium break-words">
    Capability <RichText {projectId} text={group.name} />
  </h4>
  {#if group.entry !== undefined}
    <SpecEntryCard {projectId} entry={group.entry} {comment} />
  {/if}
  {#each group.requirements as entry (entry.key)}
    <SpecEntryCard {projectId} {entry} {comment} />
  {/each}
</section>
