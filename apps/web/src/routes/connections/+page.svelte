<script lang="ts">
  import { ConnectDialog, ConnectionsList } from "#lib/features/connections/index.ts";
  import { EnvironmentStatus } from "#lib/features/environment/index.ts";
</script>

<main class="flex flex-col gap-4 p-6">
  <header class="flex items-center gap-3">
    <h1 class="flex-1 text-lg font-semibold">Connections</h1>
    <ConnectDialog />
  </header>
  <svelte:boundary>
    <ConnectionsList />
    {#snippet pending()}
      <p class="text-muted-foreground">Loading connections…</p>
    {/snippet}
  </svelte:boundary>
  <svelte:boundary>
    <EnvironmentStatus />
  </svelte:boundary>
</main>
