<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { USAGE_VIEWS, type UsageView } from "../domain/page-state.ts";
  import { USAGE_WINDOWS } from "../domain/window.ts";
  import type { UsagePage } from "../hooks/use-usage-page.svelte.ts";

  interface Props {
    page: UsagePage;
  }

  let { page }: Props = $props();
  const id = $props.id();

  const scopes = $derived(await page.scopes);
  const viewLabel = (view: UsageView) => view.charAt(0).toUpperCase() + view.slice(1);
</script>

<div class="flex flex-col gap-3">
  <div role="tablist" aria-label="Usage view" class="flex gap-1">
    {#each USAGE_VIEWS as view (view)}
      <Button
        role="tab"
        variant={page.state.view === view ? "default" : "outline"}
        aria-selected={page.state.view === view}
        onclick={() => page.select({ view })}>{viewLabel(view)}</Button
      >
    {/each}
  </div>

  <div class="flex flex-wrap items-center gap-4">
    <div role="group" aria-label="Window" class="flex gap-1">
      {#each USAGE_WINDOWS as window (window)}
        <Button
          size="sm"
          variant={page.state.window === window ? "default" : "outline"}
          aria-pressed={page.state.window === window}
          onclick={() => page.select({ window })}>{window}</Button
        >
      {/each}
    </div>

    <svelte:boundary>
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

      {#snippet pending()}<span class="text-muted-foreground text-sm">Loading filters…</span>{/snippet}
      {#snippet failed()}<span role="alert" class="text-destructive text-sm">Filters unavailable</span>{/snippet}
    </svelte:boundary>
  </div>

  <p class="text-muted-foreground text-sm">Costs are API-equivalent estimates, not a bill.</p>
</div>
