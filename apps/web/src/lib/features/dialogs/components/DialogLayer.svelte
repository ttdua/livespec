<script lang="ts">
  import * as Dialog from "#lib/shared/components/ui/dialog/index.ts";
  import type { DialogRef } from "../domain.ts";
  import { getDialogStack } from "../hooks/use-dialog-stack.svelte.ts";
  import BreadcrumbTitle from "./BreadcrumbTitle.svelte";
  import DialogFrame from "./DialogFrame.svelte";

  const OFFSET_PX = 12;

  /** `depth` is the number of dialogs above this one; 0 is the top; `latest` is the live version. */
  let {
    ref,
    i,
    depth,
    latest,
  }: { ref: DialogRef; i: number; depth: number; latest: string | null | undefined } = $props();

  const dialogs = getDialogStack();
  const isTop = $derived(depth === 0);
</script>

<Dialog.Root
  open
  onOpenChange={(open) => {
    if (!open && isTop) dialogs.closeAbove(i - 1);
  }}
>
  <Dialog.Content
    showCloseButton={isTop}
    interactOutsideBehavior="ignore"
    inert={!isTop}
    style="translate: calc(-50% - {depth * OFFSET_PX}px) calc(-50% - {depth * OFFSET_PX}px);"
    class="flex h-[80vh] w-[min(64rem,calc(100vw-2rem))] max-w-none flex-col gap-0 p-0 sm:max-w-none {isTop
      ? ''
      : 'opacity-90 brightness-95'}"
  >
    <Dialog.Title class="sr-only"><BreadcrumbTitle crumb={ref} /></Dialog.Title>
    <Dialog.Description class="sr-only">Details of {ref.kind} {ref.id}</Dialog.Description>
    <svelte:boundary>
      <DialogFrame {ref} {i} {latest} />
      {#snippet pending()}
        <p class="p-4 text-muted-foreground">Loading…</p>
      {/snippet}
    </svelte:boundary>
  </Dialog.Content>
</Dialog.Root>
