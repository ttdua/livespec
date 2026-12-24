<script lang="ts">
  import { dialogKind, getDialogStack } from "#lib/features/dialogs/index.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { plainText } from "#lib/features/references/domain.ts";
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

{#snippet prose(text: string, inButton: boolean)}
  {#if inButton}{plainText(text)}{:else}<RichText {projectId} {text} />{/if}
{/snippet}

{#snippet content(row: Extract<RelatedItem, { kind: "dialog" }>, inButton: boolean)}
  <span class="flex items-center gap-2">
    <span class="text-xs text-muted-foreground">{relatedKindLabel(row.ref.kind)}</span>
    <span class="min-w-0 flex-1 break-words">{@render prose(row.title, inButton)}</span>
    {#if row.state !== ""}<Badge variant="secondary">{row.state}</Badge>{/if}
  </span>
  {@render note(row.note, inButton)}
{/snippet}

{#snippet note(text: string | undefined, inButton: boolean)}
  {#if text !== undefined}
    <span class="block text-xs break-words text-muted-foreground">
      {@render prose(text, inButton)}
    </span>
  {/if}
{/snippet}

{#if item.kind === "reference"}
  <div class="px-2 py-1">
    <ReferenceItem {projectId} {item} {live} />
    {@render note(item.note, false)}
  </div>
{:else if dialogKind(item.ref.kind) !== undefined}
  <button
    type="button"
    class="w-full rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
    onclick={() => dialogs.open(item.ref)}
  >
    {@render content(item, true)}
  </button>
{:else}
  <div class="px-2 py-1 text-sm">{@render content(item, false)}</div>
{/if}
