<script lang="ts">
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { PickerView } from "../hooks/use-composer.svelte.ts";
  import type { PickerItem } from "../domain/picker-items.ts";

  interface Props {
    picker: PickerView;
    id: string;
    onChoose: (item: PickerItem) => void;
  }

  let { picker, id, onChoose }: Props = $props();
</script>

<div
  {id}
  role="listbox"
  aria-label={picker.trigger.char === "@" ? "References" : "Issues and pull requests"}
  class="absolute bottom-full left-0 z-20 mb-1 max-h-64 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
>
  {#if picker.message !== undefined}
    <p class="px-2 py-1 text-sm text-muted-foreground">{picker.message}</p>
  {:else if picker.items.length === 0}
    <p class="px-2 py-1 text-sm text-muted-foreground">
      {picker.loading ? "Searching…" : "No results"}
    </p>
  {:else}
    {#each picker.items as item, i (item.key)}
      <!-- mousedown, not click: the composer keeps its focus. -->
      <div
        id="{id}-{i}"
        role="option"
        tabindex="-1"
        aria-selected={i === picker.index}
        class={[
          "flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm",
          i === picker.index && "bg-accent text-accent-foreground",
        ]}
        onmousedown={(e) => {
          e.preventDefault();
          onChoose(item);
        }}
      >
        <span class="text-xs text-muted-foreground">{item.kind}</span>
        {#if item.detail !== ""}<span class="text-xs text-muted-foreground">{item.detail}</span
          >{/if}
        <span class="min-w-0 flex-1 truncate">{item.title}</span>
        {#if item.state !== ""}<Badge variant="secondary">{item.state}</Badge>{/if}
      </div>
    {/each}
  {/if}
</div>
