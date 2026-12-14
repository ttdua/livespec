<script lang="ts">
  import { resolve } from "$app/paths";
  import { AddProjectForm } from "#lib/features/projects/index.ts";
</script>

<main class="mx-auto flex max-w-3xl flex-col gap-4 p-6">
  <header class="flex items-center gap-4">
    <h1 class="flex-1 text-lg font-semibold">Add project</h1>
    <a class="text-sm underline-offset-4 hover:underline" href={resolve("/")}>Projects</a>
  </header>
  <svelte:boundary>
    <AddProjectForm />
    {#snippet pending()}
      <p class="text-muted-foreground">Loading…</p>
    {/snippet}
  </svelte:boundary>
</main>
