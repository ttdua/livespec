<script lang="ts">
  import { formatReference } from "@livespec/references";
  import { itemVersion } from "#lib/features/dialogs/domain.ts";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import * as Collapsible from "#lib/shared/components/ui/collapsible/index.ts";
  import { useRequestReads } from "../hooks/use-request-reads.svelte.ts";
  import ShownItem from "./ShownItem.svelte";

  let { item, latest }: MainPanelProps = $props();
  const reads = useRequestReads(() => item.ref.id);
  const live = { version: () => itemVersion(item.version), latest: () => itemVersion(latest) };
</script>

{#if reads.ready && reads.view !== undefined}
  {const view = $derived(reads.view)}
  <div class="flex flex-col gap-3 p-4">
    {#each view.groups as group (group.id)}
      <Collapsible.Root open role="group" aria-label={group.label}>
        <Collapsible.Trigger class="w-full text-left text-sm font-medium">
          {group.label}
        </Collapsible.Trigger>
        <Collapsible.Content class="mt-1 flex flex-col items-start gap-1">
          {#each group.items as related (related.kind === "reference" ? formatReference(related.reference) : related.kind === "session" ? related.id : related.round)}
            {#if related.kind === "round"}
              <p class="text-sm">Round {related.round} · {related.outcome}</p>
            {:else}
              <ShownItem
                projectId={view.projectId}
                item={related.kind === "session" ? { sessionId: related.id } : related}
                {live}
              />
            {/if}
          {:else}
            <p class="text-sm text-muted-foreground">None</p>
          {/each}
        </Collapsible.Content>
      </Collapsible.Root>
    {/each}
  </div>
{:else if !reads.failed}
  <p class="p-4 text-sm text-muted-foreground">Loading…</p>
{/if}
