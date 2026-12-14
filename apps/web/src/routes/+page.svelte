<script lang="ts">
  import { resolve } from "$app/paths";
  import { FirstRunSteps, getProjects, ProjectList } from "#lib/features/projects/index.ts";

  const projects = $derived(await getProjects());
</script>

<main class="mx-auto flex max-w-3xl flex-col gap-4 p-6">
  <header class="flex items-center gap-4">
    <h1 class="flex-1 text-lg font-semibold">Projects</h1>
    <nav aria-label="Main" class="flex gap-4 text-sm">
      <a class="underline-offset-4 hover:underline" href={resolve("/projects/new")}>Add project</a>
      <a class="underline-offset-4 hover:underline" href={resolve("/connections")}>Connections</a>
      <a class="underline-offset-4 hover:underline" href={resolve("/usage")}>Usage</a>
      <a class="underline-offset-4 hover:underline" href={resolve("/settings")}>Settings</a>
    </nav>
  </header>
  <svelte:boundary>
    {#if projects.length === 0}
      <FirstRunSteps />
    {:else}
      <ProjectList {projects} />
    {/if}
    {#snippet pending()}
      <p class="text-muted-foreground">Loading…</p>
    {/snippet}
  </svelte:boundary>
</main>
