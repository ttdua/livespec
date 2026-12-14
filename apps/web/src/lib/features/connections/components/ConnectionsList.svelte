<script lang="ts">
  import { useConnections } from "../hooks/use-connections.svelte.ts";
  import ConnectionRow from "./ConnectionRow.svelte";

  const connections = useConnections();
  const rows = $derived((await connections.list).connections);
</script>

{#if rows.length === 0}
  <p class="text-muted-foreground">No connections yet.</p>
{:else}
  <ul class="flex flex-col gap-3">
    {#each rows as connection (connection.ref)}
      <ConnectionRow {connection} />
    {/each}
  </ul>
{/if}
