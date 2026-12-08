<script lang="ts">
  import * as Collapsible from "#lib/shared/components/ui/collapsible/index.ts";
  import type { DialogKind } from "../dialog-kind.ts";
  import type { DialogRef, ItemView } from "../domain.ts";
  import RelatedRow from "./RelatedRow.svelte";

  let {
    kind,
    item,
    onOpen,
  }: { kind: DialogKind; item: ItemView; onOpen: (ref: DialogRef) => void } = $props();
</script>

<div class="flex flex-col gap-2 p-4">
  {#each kind.groups as group (group.id)}
    <Collapsible.Root open>
      <Collapsible.Trigger class="w-full text-left text-sm font-medium">
        {group.label}
      </Collapsible.Trigger>
      <Collapsible.Content class="mt-1 flex flex-col gap-1">
        {#each item.related[group.id] ?? [] as row (row.ref.kind + ":" + row.ref.id)}
          <RelatedRow {row} {onOpen} />
        {:else}
          <p class="text-sm text-muted-foreground">None</p>
        {/each}
      </Collapsible.Content>
    </Collapsible.Root>
  {/each}
</div>
