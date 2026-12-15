<script lang="ts">
  import { page } from "$app/state";
  import { BoardList, useBoard } from "#lib/features/board/index.ts";

  const projectId = $derived(page.params.project ?? "");
  const board = useBoard(() => projectId);
  const view = $derived(await board.loaded());
</script>

<BoardList {projectId} groups={view.shapings} kind="shaping" empty="No Shapings yet." {board} />
