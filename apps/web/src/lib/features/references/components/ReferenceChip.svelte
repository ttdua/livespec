<script lang="ts">
  import type { Reference } from "@livespec/references";
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { ChipView, ForgeChipView } from "../domain/chip-view.ts";
  import { useReferenceChip } from "../hooks/use-reference-chip.svelte.ts";

  interface Props {
    projectId: string;
    label: string;
    reference: Reference;
  }

  let { projectId, label, reference }: Props = $props();
  const dialogs = getDialogStack();
  const chip = useReferenceChip(() => ({ projectId, label, reference }));
  const forge = $derived(reference.kind === "issue" || reference.kind === "pull-request");
  const chipClass =
    "inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-sm";
</script>

<svelte:boundary>
  {#if forge}
    {@render forgeChip(await chip.forge)}
  {:else}
    {@render livespecChip(await chip.livespec)}
  {/if}
  {#snippet pending()}<span class={chipClass}>{label}</span>{/snippet}
  {#snippet failed()}<span class={chipClass}>{label}</span>{/snippet}
</svelte:boundary>

{#snippet livespecChip(view: ChipView)}
  {#if view.clickable}
    <button
      type="button"
      class={[chipClass, "hover:bg-muted"]}
      title={view.path}
      onclick={() => {
        if (chip.dialog !== undefined) dialogs.open(chip.dialog);
      }}
    >
      {@render livespecParts(view)}
    </button>
  {:else}
    <span class={chipClass} title={view.path} role="link" aria-disabled="true" tabindex="0">
      {@render livespecParts(view)}
    </span>
  {/if}
{/snippet}

{#snippet livespecParts(view: ChipView)}
  {#if view.kind !== ""}<span class="text-xs text-muted-foreground">{view.kind}</span>{/if}
  <span class="truncate">{view.title}</span>
  {#if view.state !== undefined}<Badge variant="secondary">{view.state}</Badge>{/if}
  {#each view.marks as mark (mark)}<Badge variant="outline">{mark}</Badge>{/each}
{/snippet}

{#snippet forgeChip(view: ForgeChipView)}
  {#if view.href !== undefined}
    <a
      class={[chipClass, "hover:bg-muted"]}
      href={view.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {@render forgeParts(view)}
    </a>
  {:else}
    <span class={chipClass} role="link" aria-disabled="true" tabindex="0">
      {@render forgeParts(view)}
    </span>
  {/if}
{/snippet}

{#snippet forgeParts(view: ForgeChipView)}
  <span>{view.number}</span>
  <span class="text-xs text-muted-foreground">{view.kindLabel}</span>
  <span class="truncate">{view.title}</span>
  {#if view.state !== ""}<Badge variant="secondary">{view.state}</Badge>{/if}
{/snippet}
