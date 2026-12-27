<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { Textarea } from "#lib/shared/components/ui/textarea/index.ts";
  import { messageTime } from "#lib/shared/domain/message-time.ts";
  import type { DiscussionView } from "../domain.ts";
  import type { Discussion } from "../hooks/use-discussion.svelte.ts";

  interface Props {
    projectId: string;
    requestId: string;
    /** `undefined` when it could not be read. */
    thread: DiscussionView | undefined;
    message: Discussion;
    /** A closed request takes no message. */
    closed: boolean;
  }

  let { projectId, requestId, thread, message, closed }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
  <div>
    <h3 id={uid} class="font-medium">Discussion</h3>
    <p id="{uid}-note" class="text-xs text-muted-foreground">Messages do not answer the request</p>
  </div>
  {#if thread === undefined}
    <p role="alert" class="text-destructive">Discussion unavailable</p>
  {:else if thread.messages.length === 0}
    <p class="text-muted-foreground">None</p>
  {:else}
    <ol aria-label="Discussion" class="divide-y">
      {#each thread.messages as entry (entry.seq)}
        <li class="flex flex-col gap-1 py-2">
          <div class="flex items-center gap-2 text-xs text-muted-foreground">
            <span class="font-medium text-foreground">
              {entry.author === "you" ? "You" : "Agent"}
            </span>
            <time datetime={entry.at}>{messageTime(entry.at)}</time>
          </div>
          <p class="break-words"><RichText {projectId} text={entry.text} /></p>
        </li>
      {/each}
    </ol>
  {/if}
  {#if !closed}
    <form {...message.form} {@attach message.submits} class="flex flex-col gap-1">
      <input {...message.form.fields.id.as("hidden", requestId)} />
      <input {...message.form.fields.text.as("hidden", message.text)} />
      <div class="flex items-end gap-2">
        <Textarea
          aria-label="Message to the agent"
          aria-describedby="{uid}-note {uid}-error"
          aria-invalid={message.error !== undefined}
          value={message.text}
          oninput={(e) => message.setText(e.currentTarget.value)}
        />
        <Button
          type="submit"
          variant="outline"
          aria-disabled={message.blocked}
          class="aria-disabled:opacity-50"
        >
          Send message
        </Button>
      </div>
      <p id="{uid}-error" role="alert" class="text-xs text-destructive">{message.error}</p>
    </form>
  {/if}
</section>
