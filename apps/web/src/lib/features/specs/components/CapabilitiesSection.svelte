<script lang="ts">
  import type { CapabilityRow } from "../domain.ts";
  import SectionRow from "./SectionRow.svelte";

  let {
    rows,
    onOpen,
  }: { rows: readonly CapabilityRow[]; onOpen: (id: string) => void } = $props();
</script>

<section class="flex flex-col gap-1">
  <h2 class="text-lg font-medium">Capabilities</h2>
  {#each rows as row (row.id)}
    <SectionRow badges={row.badges} onOpen={() => onOpen(row.id)}>
      <span class="font-medium">{row.name}</span>
      <span class="min-w-0 flex-1 truncate text-muted-foreground">{row.purpose}</span>
      <span class="text-xs text-muted-foreground">{row.countLabel}</span>
    </SectionRow>
  {:else}
    <p class="text-sm text-muted-foreground">None</p>
  {/each}
</section>
