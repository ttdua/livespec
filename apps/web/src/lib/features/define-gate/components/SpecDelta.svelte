<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import type { ShownDelta } from "../domain.ts";
  import CapabilitySection from "./CapabilitySection.svelte";
  import RawSpec from "./RawSpec.svelte";
  import SpecEntryCard from "./SpecEntryCard.svelte";

  interface Props {
    projectId: string;
    delta: ShownDelta;
    /** The comment box of the item `target`. */
    comment: Snippet<[target: string, label: string]>;
  }

  let { projectId, delta, comment }: Props = $props();
  const uid = $props.id();
  let raw = $state(false);
</script>

<section aria-labelledby={uid} class="flex flex-col gap-3 text-sm">
  <h3 id={uid} class="font-medium">Spec changes</h3>
  {#if delta.kind === "merged"}
    <p>The spec changes are part of the specs now.</p>
  {:else if delta.kind === "empty"}
    <p>The spec delta holds no change.</p>
  {:else}
    <div class="flex gap-1">
      <Button
        variant={raw ? "ghost" : "secondary"}
        size="xs"
        aria-pressed={!raw}
        onclick={() => (raw = false)}>Entries</Button
      >
      <Button
        variant={raw ? "secondary" : "ghost"}
        size="xs"
        aria-pressed={raw}
        onclick={() => (raw = true)}>Raw text</Button
      >
    </div>
    {#if raw}
      <RawSpec files={delta.files} />
    {:else}
      {#each delta.capabilities as group (group.key)}
        <CapabilitySection {projectId} {group} {comment} />
      {/each}
      {#each delta.others as entry (entry.key)}
        <SpecEntryCard {projectId} {entry} {comment} />
      {/each}
    {/if}
  {/if}
</section>
