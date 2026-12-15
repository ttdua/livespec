<script lang="ts">
  import type { BoardRow } from "../domain/types.ts";

  let { row }: { row: BoardRow } = $props();
  const text = $derived([row.status, ...row.reasons].filter((part) => part !== "").join(" · "));
</script>

<span class="text-sm text-muted-foreground">{text}</span>
