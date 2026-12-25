<script lang="ts">
  import type { Reference } from "@livespec/references";
  import type { ForgeChipView } from "#lib/features/references/domain.ts";
  import { useReferenceChip } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";

  interface Props {
    projectId: string;
    reference: Reference;
    label: string;
  }

  let { projectId, reference, label }: Props = $props();
  const chip = useReferenceChip(() => ({ projectId, label, reference }));
  const cardClass = "flex w-full max-w-md items-center gap-2 rounded-md border p-2 text-sm";
</script>

{#snippet body(view: ForgeChipView)}
  <span class="text-xs text-muted-foreground">{view.kindLabel}</span>
  <span class="text-muted-foreground">{view.number}</span>
  <span class="min-w-0 flex-1 truncate">{view.title}</span>
  {#if view.state !== ""}<Badge variant="secondary">{view.state}</Badge>{/if}
{/snippet}

<svelte:boundary>
  {@const view = await chip.forge}
  {#if view.href !== undefined}
    <a
      class={[cardClass, "hover:bg-muted"]}
      data-card="forge"
      href={view.href}
      target="_blank"
      rel="noopener noreferrer"
      onclick={() => chip.openedForge()}
      onauxclick={() => chip.openedForge()}
    >
      {@render body(view)}
    </a>
  {:else}
    <span class={cardClass} data-card="forge">{@render body(view)}</span>
  {/if}
  {#snippet pending()}<span class="text-sm text-muted-foreground">{label}</span>{/snippet}
  {#snippet failed()}<span class="text-sm text-muted-foreground">{label}</span>{/snippet}
</svelte:boundary>
