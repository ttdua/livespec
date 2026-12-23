<script lang="ts">
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { messageTime } from "#lib/shared/domain/message-time.ts";
  import { useActionFocus } from "../hooks/use-action-focus.svelte.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import { useThread } from "../hooks/use-thread.svelte.ts";

  interface Props {
    projectId: string;
    shapingId: string;
    live: LiveItem;
  }

  let { projectId, shapingId, live }: Props = $props();
  const uid = $props.id();
  const dialogs = getDialogStack();
  const thread = useThread(() => shapingId, {
    version: () => live.version(),
    latest: () => live.latest(),
  });
  let heading = $state<HTMLElement | null>(null);
  let older = $state<HTMLElement | null>(null);
  useActionFocus(() => thread.log?.next, { group: () => older, heading: () => heading });
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
  <div class="flex items-center justify-between gap-2">
    <h3 bind:this={heading} tabindex="-1" id={uid} class="font-medium">Thread</h3>
    <Button
      variant="outline"
      size="sm"
      onclick={() => dialogs.openOrReturn({ kind: "chat", id: projectId })}
    >
      Open chat
    </Button>
  </div>
  {#if thread.log !== undefined}
    {#if thread.log.next !== undefined}
      <div bind:this={older} tabindex="-1">
        <Button
          variant="outline"
          size="sm"
          aria-disabled={thread.loadingOlder}
          class="aria-disabled:opacity-50"
          onclick={() => void thread.loadOlder()}
        >
          Load older
        </Button>
      </div>
    {/if}
    {#if thread.olderFailed}
      <p role="alert" class="text-destructive">Older messages could not be loaded</p>
    {/if}
    {#if thread.log.messages.length === 0}
      <p class="text-muted-foreground">None</p>
    {:else}
      <ol aria-label="Thread" class="divide-y">
        {#each thread.log.messages as message (message.id)}
          <li class="flex flex-col gap-1 py-2">
            <div class="flex items-center gap-2 text-xs text-muted-foreground">
              <span class="font-medium text-foreground">
                {message.author === "you" ? "You" : "Orchestrator"}
              </span>
              <time datetime={message.at}>{messageTime(message.at)}</time>
            </div>
            <p class="break-words"><RichText {projectId} text={message.text} /></p>
          </li>
        {/each}
      </ol>
    {/if}
  {:else if thread.failed}
    <p role="alert" class="text-destructive">Thread unavailable</p>
  {:else}
    <p class="text-muted-foreground">Loading…</p>
  {/if}
</section>
