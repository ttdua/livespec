<script lang="ts">
  import ChatButton from "#lib/features/chat/components/ChatButton.svelte";
  import type { BoardHook } from "../hooks/use-board.svelte.ts";
  import type { BoardGroup } from "../domain/types.ts";
  import BoardGroupView from "./BoardGroup.svelte";

  let {
    projectId,
    groups,
    empty,
    board,
  }: {
    projectId: string;
    groups: readonly BoardGroup[];
    empty: string;
    board: BoardHook;
  } = $props();
</script>

<div class="flex justify-end"><ChatButton {projectId} /></div>

{#if groups.length === 0}
  <p class="py-8 text-sm text-muted-foreground">{empty}</p>
{:else}
  <div class="flex flex-col gap-4">
    {#each groups as group (group.key)}
      <BoardGroupView {projectId} {group} {board} />
    {/each}
  </div>
{/if}
