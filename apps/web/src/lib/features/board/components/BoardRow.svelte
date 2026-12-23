<script lang="ts">
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { itemLink } from "#lib/features/timelines/domain.ts";
  import { formatSince } from "#lib/shared/domain/since.ts";
  import type { BoardHook } from "../hooks/use-board.svelte.ts";
  import { openOnPlainClick } from "../domain/link-click.ts";
  import type { BoardRow } from "../domain/types.ts";
  import StatusLine from "./StatusLine.svelte";

  let { projectId, row, board }: { projectId: string; row: BoardRow; board: BoardHook } = $props();

  const href = $derived(itemLink(projectId, row));
  const dialogs = getDialogStack();
  const error = $derived(board.error(row.id));
</script>

<li class="flex flex-col gap-1 py-2">
  <div class="flex items-center gap-3">
    <a
      {href}
      class="flex min-w-0 flex-1 items-center gap-3"
      onclick={(event) =>
        openOnPlainClick(event, () => dialogs.open({ kind: row.kind, id: row.id }))}
    >
      {#if row.waiting}
        <span
          role="img"
          aria-label="Waiting for you"
          class="size-2 shrink-0 rounded-full bg-primary"
        ></span>
      {/if}
      <span class="truncate font-medium">{row.name}</span>
      {#each row.refs as ref (ref)}
        <span class="text-sm text-muted-foreground">{ref}</span>
      {/each}
      <StatusLine {row} />
      {#if row.outcome}<span class="text-sm">{row.outcome}</span>{/if}
      {#if row.pending}<span class="text-sm">{row.pending}</span>{/if}
      <span class="ml-auto text-sm text-muted-foreground">
        {formatSince(row.updatedAt, board.now)}
      </span>
    </a>
    {#each row.actions as action (action)}
      {#if action === "start"}
        <button
          type="button"
          class="rounded-lg text-sm underline outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label={`Start ${row.name}`}
          onclick={() => board.start(row.id)}
        >
          Start
        </button>
      {:else}
        <button
          type="button"
          class="rounded-lg text-sm underline outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label={`Pause ${row.name}`}
          onclick={() => board.pause(row.id)}
        >
          Pause
        </button>
      {/if}
    {/each}
  </div>
  {#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
</li>
