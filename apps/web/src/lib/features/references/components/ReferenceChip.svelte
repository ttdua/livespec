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
    /** `false` for a chip the app builds itself (thread, routing target, related row). */
    trackVersion?: boolean;
  }

  let { projectId, label, reference, trackVersion = true }: Props = $props();
  const dialogs = getDialogStack();
  const chip = useReferenceChip(() => ({ projectId, label, reference, trackVersion }));
  const forge = $derived(reference.kind === "issue" || reference.kind === "pull-request");
  const chipClass =
    "group relative inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-sm";
  const tipClass =
    "absolute bottom-full left-0 z-10 mb-1 max-w-xs truncate rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md";
  const tipId = $props.id();
  let open = $state(false);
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
      aria-describedby={view.path === undefined ? undefined : tipId}
      onclick={() => {
        if (chip.dialog !== undefined) dialogs.open(chip.dialog);
      }}
    >
      {@render livespecParts(view)}
      {@render pathTip(view.path, true)}
    </button>
  {:else}
    <button
      type="button"
      class={[chipClass, "hover:bg-muted"]}
      aria-expanded={open}
      aria-controls={tipId}
      aria-describedby={tipId}
      onclick={() => (open = !open)}
    >
      {@render livespecParts(view)}
      {@render pathTip(view.path ?? label, true)}
    </button>
  {/if}
{/snippet}

{#snippet pathTip(text: string | undefined, hoverable: boolean)}
  {#if text !== undefined}
    <span
      id={tipId}
      role="tooltip"
      class={[
        tipClass,
        open ? "block" : "hidden",
        hoverable && "group-hover:block group-focus-visible:block",
      ]}>{text}</span
    >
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
      onclick={() => chip.openedForge()}
      onauxclick={() => chip.openedForge()}
    >
      {@render forgeParts(view)}
    </a>
  {:else}
    <button
      type="button"
      class={[chipClass, "hover:bg-muted"]}
      aria-expanded={open}
      aria-controls={tipId}
      aria-describedby={tipId}
      onclick={() => (open = !open)}
    >
      {@render forgeParts(view)}
      {@render pathTip(label, true)}
    </button>
  {/if}
{/snippet}

{#snippet forgeParts(view: ForgeChipView)}
  <span>{view.number}</span>
  <span class="text-xs text-muted-foreground">{view.kindLabel}</span>
  <span class="truncate">{view.title}</span>
  {#if view.state !== ""}<Badge variant="secondary">{view.state}</Badge>{/if}
{/snippet}
