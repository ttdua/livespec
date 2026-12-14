<script lang="ts">
  import type { HistoryEntry } from "../domain.ts";

  let { history }: { history: readonly HistoryEntry[] } = $props();
</script>

<section class="flex flex-col gap-1">
  <h3 class="text-sm font-medium">History</h3>
  {#each history as entry (entry.itemId + "@" + entry.version)}
    <p class="text-sm">
      <span class="font-medium">{entry.itemTitle}</span>
      <span class="text-muted-foreground">
        version {entry.version} by {entry.changeName}{entry.removed ? ", removed" : ""}
      </span>
    </p>
  {:else}
    <p class="text-sm text-muted-foreground">None</p>
  {/each}
</section>
