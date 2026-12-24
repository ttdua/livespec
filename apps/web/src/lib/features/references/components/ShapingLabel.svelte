<script lang="ts">
  import { dialogKind, getDialogStack } from "#lib/features/dialogs/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";

  interface Props {
    id: string;
    title: string;
    status: string;
  }

  let { id, title, status }: Props = $props();
  const dialogs = getDialogStack();
</script>

{#snippet parts()}
  <span class="text-xs text-muted-foreground">shaping</span>
  <span class="truncate">{title}</span>
  <Badge variant="secondary">{status}</Badge>
{/snippet}

{#if dialogKind("shaping") !== undefined}
  <button
    type="button"
    class="inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-sm hover:bg-muted"
    onclick={() => dialogs.open({ kind: "shaping", id })}
  >
    {@render parts()}
  </button>
{:else}
  <span class="inline-flex max-w-full items-center gap-1 text-sm">{@render parts()}</span>
{/if}
