<script lang="ts">
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useBelowDialog } from "../hooks/use-below-dialog.svelte.ts";
  import { useChat } from "../hooks/use-chat.svelte.ts";
  import { useChatScroll } from "../hooks/use-chat-scroll.svelte.ts";
  import { useComposer } from "../hooks/use-composer.svelte.ts";
  import { usePageEnds } from "../hooks/use-page-ends.svelte.ts";
  import Composer from "./Composer.svelte";
  import MessageItem from "./MessageItem.svelte";

  let { item }: MainPanelProps = $props();
  const projectId = $derived(item.ref.id);

  const chat = useChat(() => projectId, true);
  const { pages } = chat;
  const below = useBelowDialog(() => projectId);
  const composer = useComposer(
    () => projectId,
    () => below.below,
    pages,
  );
  const shown = $derived(pages.entries.toReversed());
  const scroll = useChatScroll(
    () => projectId,
    pages,
    () => chat.ready,
  );
  const replyLabel = $derived.by(() => {
    const thread = composer.reply?.thread;
    if (thread === undefined) return undefined;
    const related = chat.related;
    return thread.kind === "change"
      ? related?.changes[thread.id]?.name
      : related?.shapings[thread.id]?.title;
  });

  let list = $state<HTMLElement>();
  let top = $state<HTMLElement>();
  let bottom = $state<HTMLElement>();

  $effect(() => (list === undefined ? undefined : scroll.attach(list)));
  usePageEnds(
    () => list,
    () => top,
    () => bottom,
    pages,
    scroll,
  );
</script>

<div class="relative flex min-h-0 flex-1 flex-col">
  <div bind:this={list} class="min-h-0 flex-1 overflow-y-auto px-4" data-chat-list>
    {#if pages.error !== undefined}
      <p role="alert" class="py-4 text-sm text-destructive">{pages.error}</p>
    {:else if !chat.ready}
      <p class="py-4 text-sm text-muted-foreground">Loading…</p>
    {:else}
      <div bind:this={top} class="h-px"></div>
      {#if pages.hasOlder}
        <p class="py-2 text-center text-xs text-muted-foreground">Loading older messages…</p>
      {/if}
      <ul class="divide-y">
        {#each shown as entry (entry.message.id)}
          <MessageItem
            {projectId}
            {entry}
            related={chat.related}
            refusal={chat.refusal(entry.message.id)}
            onRedirect={(choice) => void chat.redirect(entry.message.id, choice)}
            onPick={(index) => void chat.pick(entry, index)}
            onReply={composer.setReply}
          />
        {:else}
          <li class="py-8 text-center text-sm text-muted-foreground">No messages yet.</li>
        {/each}
      </ul>
      <div bind:this={bottom} class="h-px"></div>
      {#if pages.hasNewer}
        <p class="py-2 text-center text-xs text-muted-foreground">Loading newer messages…</p>
      {/if}
    {/if}
  </div>
  {#if scroll.control !== undefined}
    <div class="absolute bottom-24 left-1/2 -translate-x-1/2">
      <Button size="sm" onclick={scroll.jump}>
        {scroll.control === "new" ? "New messages" : "Jump to latest"}
      </Button>
    </div>
  {/if}
  <Composer {projectId} {composer} {replyLabel} />
</div>
