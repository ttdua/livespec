<script lang="ts">
  import type { TextRow } from "../domain.ts";
  import SectionRow from "./SectionRow.svelte";

  let {
    heading,
    row,
    onOpen,
  }: { heading: string; row: TextRow | null; onOpen: (id: string) => void } = $props();
</script>

<section class="flex flex-col gap-1">
  <h2 class="text-lg font-medium">{heading}</h2>
  {#if row === null}
    <p class="text-sm text-muted-foreground">None</p>
  {:else}
    <SectionRow badges={row.badges} onOpen={() => onOpen(row.id)}>
      <span class="min-w-0 flex-1 truncate">{row.firstLine}</span>
    </SectionRow>
  {/if}
</section>
