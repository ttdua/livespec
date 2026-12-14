<script lang="ts">
  import type { UsagePage } from "../hooks/use-usage-page.svelte.ts";

  interface Props {
    page: UsagePage;
  }

  let { page }: Props = $props();
  const id = $props.id();
  const scopes = $derived(await page.scopes);
</script>

  <label for="{id}-project" class="sr-only">Project</label>
  <select
    id="{id}-project"
    class="border-input bg-background h-8 rounded-lg border px-2 text-sm"
    value={page.state.projectId ?? ""}
    onchange={(e) => page.select({ projectId: e.currentTarget.value || undefined })}
  >
    <option value="">All projects</option>
    {#each scopes.projects as project (project.id)}
      <option value={project.id}>{project.name}</option>
    {/each}
  </select>
  {#if page.state.projectId !== undefined}
    <label for="{id}-change" class="sr-only">Change</label>
    <select
      id="{id}-change"
      class="border-input bg-background h-8 rounded-lg border px-2 text-sm"
      value={page.state.changeId ?? ""}
      onchange={(e) => page.select({ changeId: e.currentTarget.value || undefined })}
    >
      <option value="">All changes</option>
      {#each scopes.changes as change (change.id)}
        <option value={change.id}>{change.name}</option>
      {/each}
    </select>
  {/if}
