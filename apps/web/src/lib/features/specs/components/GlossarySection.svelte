<script lang="ts">
  import type { TermRow } from "../domain.ts";
  import { useGlossarySearch } from "../hooks/use-glossary-search.svelte.ts";
  import SectionRow from "./SectionRow.svelte";

  let { rows, onOpen }: { rows: readonly TermRow[]; onOpen: (id: string) => void } = $props();

  const search = useGlossarySearch(() => rows);
</script>

<section class="flex flex-col gap-1">
  <h2 class="text-lg font-medium">Glossary</h2>
  {#if rows.length === 0}
    <p class="text-sm text-muted-foreground">None</p>
  {:else}
    <input
      type="search"
      aria-label="Search glossary"
      placeholder="Search glossary"
      class="rounded-md border bg-background px-3 py-1 text-sm"
      bind:value={search.text}
    />
    {#each search.matches as row (row.id)}
      <SectionRow badges={row.badges} onOpen={() => onOpen(row.id)}>
        <span class="font-medium">{row.term}</span>
        <span class="min-w-0 flex-1 truncate text-muted-foreground">{row.definition}</span>
      </SectionRow>
    {:else}
      <p class="text-sm text-muted-foreground">No matching terms</p>
    {/each}
  {/if}
</section>
