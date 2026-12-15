<script lang="ts">
  import type { BoardHook } from "../hooks/use-board.svelte.ts";
  import type { BoardGroup } from "../domain/types.ts";
  import BoardRow from "./BoardRow.svelte";

  let { projectId, group, board }: { projectId: string; group: BoardGroup; board: BoardHook } =
    $props();
</script>

<details open={!group.folded}>
  <summary class="cursor-pointer font-medium">{group.label} ({group.rows.length})</summary>
  <ul class="divide-y">
    {#each group.rows as row (row.id)}
      <BoardRow {projectId} {row} {board} />
    {/each}
  </ul>
</details>
