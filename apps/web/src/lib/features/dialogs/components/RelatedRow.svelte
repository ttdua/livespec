<script lang="ts">
  import { plainText } from "#lib/features/references/domain.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { DialogRef, RelatedRow } from "../domain.ts";
  import { dialogKind } from "../kinds.ts";

  let { row, onOpen }: { row: RelatedRow; onOpen: (ref: DialogRef) => void } = $props();
</script>

{#snippet content()}
  <span class="text-xs text-muted-foreground">{row.kind}</span>
  <span class="min-w-0 flex-1 truncate">{plainText(row.title)}</span>
  <Badge variant="secondary">{row.state}</Badge>
{/snippet}

{#if dialogKind(row.ref.kind) !== undefined}
  <button
    type="button"
    class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
    onclick={() => onOpen(row.ref)}
  >
    {@render content()}
  </button>
{:else}
  <span class="flex w-full items-center gap-2 px-2 py-1 text-sm">
    {@render content()}
  </span>
{/if}
