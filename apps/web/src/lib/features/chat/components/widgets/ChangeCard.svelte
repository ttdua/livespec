<script lang="ts">
  import type { Reference } from "@livespec/references";
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { ReferenceChip, useReferenceChip } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { changeCardView } from "../../domain/cards.ts";
  import type { RelatedView } from "../../domain/views.ts";

  interface Props {
    projectId: string;
    reference: Reference;
    related: RelatedView | undefined;
  }

  let { projectId, reference, related }: Props = $props();
  const changeId = $derived(reference.id);
  const dialogs = getDialogStack();
  const card = $derived(related === undefined ? undefined : changeCardView(changeId, related));
  const chip = useReferenceChip(() => ({ projectId, label: changeId, reference }));
</script>

{#if card === undefined}
  <ReferenceChip {projectId} label={changeId} {reference} />
{:else}
  <button
    type="button"
    class="flex w-full max-w-md flex-col gap-1 rounded-md border p-2 text-left text-sm hover:bg-muted"
    data-card="change"
    onclick={() => {
      if (chip.dialog !== undefined) dialogs.open(chip.dialog);
    }}
  >
    <span class="flex items-center gap-2">
      <span class="text-xs text-muted-foreground">change</span>
      <span class="truncate font-medium">{card.name}</span>
      <Badge variant="secondary">{card.state}</Badge>
      {#if card.waiting !== undefined}<Badge variant="outline">{card.waiting}</Badge>{/if}
    </span>
    {#if card.statusLine !== undefined}
      <span class="text-xs text-muted-foreground">{card.statusLine}</span>
    {/if}
  </button>
{/if}
