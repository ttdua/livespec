<script lang="ts">
  import type { DecisionRow } from "../domain.ts";
  import SectionRow from "./SectionRow.svelte";

  let {
    rows,
    onOpen,
  }: { rows: readonly DecisionRow[]; onOpen: (id: string) => void } = $props();
</script>

<section class="flex flex-col gap-1">
  <h2 class="text-lg font-medium">Decisions</h2>
  {#each rows as row (row.id)}
    <SectionRow badges={row.badges} onOpen={() => onOpen(row.id)}>
      <span class="min-w-0 flex-1 truncate">{row.number}. {row.title}</span>
      <span class="text-xs text-muted-foreground">
        {row.status === "superseded" && row.successorNumber !== null
          ? `superseded by ${row.successorNumber}`
          : row.status}
      </span>
    </SectionRow>
  {:else}
    <p class="text-sm text-muted-foreground">None</p>
  {/each}
</section>
