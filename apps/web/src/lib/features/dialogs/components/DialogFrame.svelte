<script lang="ts">
  import { ScrollArea } from "#lib/shared/components/ui/scroll-area/index.ts";
  import { dialogKind } from "../kinds.ts";
  import { formatDialogRef, type DialogRef } from "../domain.ts";
  import { getDialogStack } from "../hooks/use-dialog-stack.svelte.ts";
  import { useDialogItem } from "../hooks/use-dialog-item.svelte.ts";
  import ContentChangedBanner from "./ContentChangedBanner.svelte";
  import DialogActions from "./DialogActions.svelte";
  import DialogBreadcrumb from "./DialogBreadcrumb.svelte";
  import NotFoundDialog from "./NotFoundDialog.svelte";
  import RelatedPanel from "./RelatedPanel.svelte";

  let { ref, i, latest }: { ref: DialogRef; i: number; latest: string | null | undefined } =
    $props();

  const dialogs = getDialogStack();
  const kind = $derived(dialogKind(ref.kind));
  const dialogItem = useDialogItem(
    () => ref,
    () => latest,
    () => kind?.live === true,
  );
  const item = $derived(dialogItem.item);
  const top = $derived(i === dialogs.stack.length - 1);
</script>

<div class="flex min-h-0 flex-1 flex-col">
  <DialogBreadcrumb {i} />
  <DialogActions />
  {#if !dialogItem.ready}
    <p class="p-4 text-muted-foreground">Loading…</p>
  {:else if kind !== undefined && item !== null}
    {#if dialogItem.stale}
      <ContentChangedBanner onReload={dialogItem.reload} />
    {/if}
    <div class="flex min-h-0 flex-1">
      {#if kind.fill === true}
        <div class="flex min-h-0 min-w-0 flex-1 flex-col">
          <kind.Main
            {item}
            stale={dialogItem.stale}
            dialogKey={formatDialogRef(ref)}
            {latest}
            {top}
          />
        </div>
      {:else}
        <ScrollArea class="min-w-0 flex-1">
          <div class="p-4">
            <kind.Main
              {item}
              stale={dialogItem.stale}
              dialogKey={formatDialogRef(ref)}
              {latest}
              {top}
            />
          </div>
        </ScrollArea>
      {/if}
      <ScrollArea class="w-72 shrink-0 border-l">
        {#if kind.Related !== undefined}
          <kind.Related
            {item}
            stale={dialogItem.stale}
            dialogKey={formatDialogRef(ref)}
            {latest}
            {top}
          />
        {:else}
          <RelatedPanel {kind} {item} onOpen={dialogs.open} />
        {/if}
      </ScrollArea>
    </div>
  {:else}
    <ScrollArea class="min-h-0 flex-1">
      <NotFoundDialog {ref} />
    </ScrollArea>
  {/if}
</div>
