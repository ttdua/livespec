<script lang="ts">
  import type { Reference } from "@livespec/references";
  import { formatReference } from "@livespec/references";
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { chipView } from "#lib/features/references/domain.ts";
  import { resolveRef, useReferenceChip } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";

  interface Props {
    projectId: string;
    reference: Reference;
  }

  let { projectId, reference }: Props = $props();
  const requestId = $derived(reference.id);
  const dialogs = getDialogStack();
  const chip = useReferenceChip(() => ({ projectId, label: requestId, reference }));
  const view = $derived(resolveRef({ projectId, ref: formatReference(reference) }));
</script>

<svelte:boundary>
  {@const card = chipView(requestId, await view, chip.dialog !== undefined)}
  <button
    type="button"
    class="flex w-full max-w-md items-center gap-2 rounded-md border p-2 text-left text-sm hover:bg-muted"
    data-card="request"
    onclick={() => {
      if (chip.dialog !== undefined) dialogs.open(chip.dialog);
    }}
  >
    <span class="text-xs text-muted-foreground">request</span>
    <span class="min-w-0 flex-1 truncate">{card.title}</span>
    {#if card.state !== undefined}<Badge variant="secondary">{card.state}</Badge>{/if}
    {#each card.marks as mark (mark)}<Badge variant="outline">{mark}</Badge>{/each}
  </button>
  {#snippet pending()}<span class="text-sm text-muted-foreground">{requestId}</span>{/snippet}
  {#snippet failed()}<span class="text-sm text-muted-foreground">{requestId}</span>{/snippet}
</svelte:boundary>
