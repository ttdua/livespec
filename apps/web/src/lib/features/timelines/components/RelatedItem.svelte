<script lang="ts">
  import { dialogKind, getDialogStack } from "#lib/features/dialogs/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { relatedKindLabel, type RelatedItem } from "../domain.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import ReferenceItem from "./ReferenceItem.svelte";

  interface Props {
    projectId: string;
    item: RelatedItem;
    live: LiveItem;
  }

  let { projectId, item, live }: Props = $props();
  const dialogs = getDialogStack();
</script>

{#snippet content(row: Extract<RelatedItem, { kind: "dialog" }>)}
  <span class="flex items-center gap-2">
    <span class="text-xs text-muted-foreground">{relatedKindLabel(row.ref.kind)}</span>
    <span class="min-w-0 flex-1 break-words">{row.title}</span>
    {#if row.state !== ""}<Badge variant="secondary">{row.state}</Badge>{/if}
  </span>
  {@render note(row.note)}
{/snippet}

{#snippet note(text: string | undefined)}
  {#if text !== undefined}
    <span class="block text-xs break-words text-muted-foreground">{text}</span>
  {/if}
{/snippet}

{#if item.kind === "reference"}
  <div class="px-2 py-1">
    <ReferenceItem {projectId} {item} {live} />
    {@render note(item.note)}
  </div>
{:else if dialogKind(item.ref.kind) !== undefined}
  <button
    type="button"
    class="w-full rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
    onclick={() => dialogs.open(item.ref)}
  >
    {@render content(item)}
  </button>
{:else}
  <div class="px-2 py-1 text-sm">{@render content(item)}</div>
{/if}
