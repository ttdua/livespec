<script lang="ts">
  import * as v from "valibot";
  import { itemVersion } from "#lib/features/dialogs/domain.ts";
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { CostGroup } from "#lib/features/usage/index.ts";
  import * as Collapsible from "#lib/shared/components/ui/collapsible/index.ts";
  import { keyedItems } from "../domain.ts";
  import { useFirstReads } from "../hooks/use-first-reads.svelte.ts";
  import { relatedBodySchema } from "../schemas/body.schema.ts";
  import RelatedItem from "./RelatedItem.svelte";

  let { item, latest }: MainPanelProps = $props();
  const body = $derived(v.parse(relatedBodySchema, item.body));
  const live = { version: () => itemVersion(item.version), latest: () => itemVersion(latest) };
  const reads = useFirstReads(() => item.ref);
</script>

{#if reads.ready}
  <div class="flex flex-col gap-3 p-4">
    {#each body.groups as group (group.id)}
      <Collapsible.Root open role="group" aria-label={group.label}>
        <Collapsible.Trigger class="w-full text-left text-sm font-medium">
          {group.label}
        </Collapsible.Trigger>
        <Collapsible.Content class="mt-1 flex flex-col gap-1">
          {#each keyedItems(group.items) as related (related.key)}
            <RelatedItem projectId={body.projectId} item={related.item} {live} />
          {:else}
            <p class="text-sm text-muted-foreground">None</p>
          {/each}
        </Collapsible.Content>
      </Collapsible.Root>
    {/each}
    {#if item.ref.kind === "change"}
      <CostGroup projectId={body.projectId} changeId={item.ref.id} />
    {/if}
  </div>
{:else}
  <p class="p-4 text-sm text-muted-foreground">Loading…</p>
{/if}
