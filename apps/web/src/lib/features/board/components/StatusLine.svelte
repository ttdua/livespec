<script lang="ts">
  import type { BoardRow } from "../domain/types.ts";
  import { statusText } from "#lib/shared/domain/status-text.ts";

  let { row }: { row: BoardRow } = $props();
  const text = $derived(statusText(row));
</script>

<span class="text-sm text-muted-foreground">{text}</span>
