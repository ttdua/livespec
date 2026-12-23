<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { USAGE_VIEWS, type UsageView } from "../domain/page-state.ts";
  import { USAGE_WINDOWS } from "../domain/window.ts";
  import UsageFilters from "./UsageFilters.svelte";
  import type { UsagePage } from "../hooks/use-usage-page.svelte.ts";

  interface Props {
    page: UsagePage;
  }

  let { page }: Props = $props();

  const viewLabel = (view: UsageView) => view.charAt(0).toUpperCase() + view.slice(1);
</script>

<div class="flex flex-col gap-3">
  <div role="group" aria-label="Usage view" class="flex gap-1">
    {#each USAGE_VIEWS as view (view)}
      <Button
        variant={page.state.view === view ? "default" : "outline"}
        aria-pressed={page.state.view === view}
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
      <UsageFilters {page} />
      {#snippet pending()}<span class="text-muted-foreground text-sm">Loading filters…</span
        >{/snippet}
      {#snippet failed()}<span role="alert" class="text-destructive text-sm"
          >Filters unavailable</span
        >{/snippet}
    </svelte:boundary>
  </div>

  <p class="text-muted-foreground text-sm">Costs are API-equivalent estimates, not a bill.</p>
</div>
