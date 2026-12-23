<script lang="ts">
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useBelowDialog } from "../hooks/use-below-dialog.svelte.ts";
  import { useChat } from "../hooks/use-chat.svelte.ts";
  import { useChatScroll } from "../hooks/use-chat-scroll.svelte.ts";
  import { useComposer } from "../hooks/use-composer.svelte.ts";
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
  );
  /** Oldest first for display; the pages are newest first. */
  const shown = $derived(pages.entries.toReversed());
  const scroll = useChatScroll(
    () => projectId,
    () => pages.entries[0]?.message.id,
    () => chat.ready && list !== undefined,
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

  // Attached once per list element; the position is restored when the first messages are rendered.
  $effect(() => (list === undefined ? undefined : scroll.attach(list)));

  // Loading the next older page when the top of the conversation scrolls into view.
  $effect(() => {
    const node = top;
    const root = list;
    if (node === undefined || root === undefined) return;
    const observer = new IntersectionObserver(
      (hits) => {
        if (hits.some((h) => h.isIntersecting) && pages.hasOlder)
          void scroll.keepView(pages.loadOlder);
      },
      { root },
    );
    observer.observe(node);
    return () => observer.disconnect();
  });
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
            onReply={composer.setReply}
          />
        {:else}
          <li class="py-8 text-center text-sm text-muted-foreground">No messages yet.</li>
        {/each}
      </ul>
    {/if}
  </div>
  {#if scroll.newMessages}
    <div class="absolute bottom-24 left-1/2 -translate-x-1/2">
      <Button size="sm" onclick={scroll.toBottom}>New messages</Button>
    </div>
  {/if}
  <Composer {projectId} {composer} {replyLabel} />
</div>
