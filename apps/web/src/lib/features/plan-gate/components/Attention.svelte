<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { Attention } from "../domain.ts";

  interface Props {
    items: readonly Attention[];
  }

  let { items }: Props = $props();
  const uid = $props.id();
</script>

{#if items.length > 0}
  <section aria-labelledby={uid} class="flex flex-col gap-1 text-sm">
    <h3 id={uid} class="font-medium">Needs attention</h3>
    <ul class="flex flex-col gap-1">
      {#each items as item, i (i)}
        <li class={["flex gap-2 break-words", item.blocks && "text-destructive"]}>
          {#if item.blocks}
            <TriangleAlertIcon
              class="mt-0.5 size-4 shrink-0"
              role="img"
              aria-label="Blocks the approval"
            />
          {/if}
          <span>{item.text}</span>
        </li>
      {/each}
    </ul>
  </section>
{/if}
