<script lang="ts">
  import { useRuntimes } from "../hooks/use-runtimes.svelte.ts";
  import RuntimeAddForm from "./RuntimeAddForm.svelte";
  import RuntimeRow from "./RuntimeRow.svelte";

  const runtimes = useRuntimes();
  const pool = $derived(await runtimes.pool);
  const vanished = $derived(
    pool.runtimes.some((runtime) => runtime.id === runtimes.vanished?.id)
      ? null
      : runtimes.vanished,
  );
</script>

<section class="flex flex-col gap-3" aria-labelledby="runtimes-title">
  <h2 id="runtimes-title" class="text-lg font-medium">Agent runtimes</h2>
  {#if vanished !== null}
    <p role="alert" class="text-destructive text-xs">{vanished.id}: {vanished.message}</p>
  {/if}
  <ul class="flex flex-col gap-3">
    {#each pool.runtimes as runtime (runtime.id)}
      <RuntimeRow {runtime} {runtimes} />
    {:else}
      <li class="text-muted-foreground text-sm">No runtimes yet.</li>
    {/each}
  </ul>
  <RuntimeAddForm form={runtimes.add} choices={pool.choices} />
</section>
