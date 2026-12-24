<script lang="ts">
  import { dialogKind, getDialogStack } from "#lib/features/dialogs/index.ts";
  import { plainText } from "#lib/features/references/domain.ts";
  import { ReferenceChip } from "#lib/features/references/index.ts";
  import { referenceView, type LabelledReference } from "../domain.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import LiveChip from "./LiveChip.svelte";

  interface Props {
    projectId: string;
    item: LabelledReference;
    /** The dialog item the reference is shown in. */
    live: LiveItem;
  }

  let { projectId, item, live }: Props = $props();
  const dialogs = getDialogStack();
  const label = $derived(plainText(item.label));
  const view = $derived(
    referenceView(projectId, item, (kind) => dialogKind(kind) !== undefined),
  );
</script>

{#if view.kind === "chip"}
  <LiveChip {projectId} {label} reference={view.reference} {live} />
{:else if view.kind === "forge-chip"}
  <ReferenceChip {projectId} {label} reference={view.reference} trackVersion={false} />
{:else if view.kind === "dialog"}
  <button
    type="button"
    class="inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-left text-sm hover:bg-muted"
    onclick={() => dialogs.open(view.ref)}
  >
    <span class="text-xs text-muted-foreground">{view.itemKind}</span>
    <span class="truncate">{label}</span>
  </button>
{:else if view.kind === "text"}
  <span class="inline-flex max-w-full items-center gap-1 text-sm">
    {#if view.itemKind !== undefined}
      <span class="text-xs text-muted-foreground">{view.itemKind}</span>
    {/if}
    <span class="break-words">{label}</span>
  </span>
{/if}
