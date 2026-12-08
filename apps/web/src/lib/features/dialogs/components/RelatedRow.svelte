<script lang="ts">
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { DialogRef, RelatedRow } from "../domain.ts";

  let { row, onOpen }: { row: RelatedRow; onOpen: (ref: DialogRef) => void } = $props();
</script>

<button
  type="button"
  class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
  onclick={() => onOpen(row.ref)}
>
  <span class="text-xs text-muted-foreground">{row.kind}</span>
  <span class="min-w-0 flex-1 truncate">{row.title}</span>
  <Badge variant="secondary">{row.state}</Badge>
</button>
