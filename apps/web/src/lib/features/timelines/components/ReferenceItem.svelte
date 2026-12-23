<script lang="ts">
  import { dialogKind, getDialogStack } from "#lib/features/dialogs/index.ts";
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
  const view = $derived(
    referenceView(projectId, item, (kind) => dialogKind(kind) !== undefined),
  );
</script>

{#if view.kind === "chip"}
  <LiveChip {projectId} label={item.label} reference={view.reference} {live} />
{:else if view.kind === "forge-chip"}
  <ReferenceChip {projectId} label={item.label} reference={view.reference} trackVersion={false} />
{:else if view.kind === "dialog"}
  <button
    type="button"
    class="inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-left text-sm hover:bg-muted"
    onclick={() => dialogs.open(view.ref)}
  >
    <span class="text-xs text-muted-foreground">{view.itemKind}</span>
    <span class="truncate">{item.label}</span>
  </button>
{:else}
  <span class="text-sm break-words">{item.label}</span>
{/if}
