<script lang="ts">
  import { ReferenceChip, RichText, ShapingLabel } from "#lib/features/references/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { messageTime } from "#lib/shared/domain/message-time.ts";
  import { cardKind, widgetReferences } from "../domain/cards.ts";
  import type { RedirectChoice } from "../domain/redirect.ts";
  import type { ChatEntryView, RelatedView } from "../domain/views.ts";
  import type { ReplyTarget } from "../hooks/use-composer.svelte.ts";
  import QuestionChoices from "./QuestionChoices.svelte";
  import RoutingLine from "./RoutingLine.svelte";
  import ChangeCard from "./widgets/ChangeCard.svelte";
  import ForgeCard from "./widgets/ForgeCard.svelte";
  import RequestCard from "./widgets/RequestCard.svelte";

  interface Props {
    projectId: string;
    entry: ChatEntryView;
    related: RelatedView | undefined;
    refusal: string | undefined;
    onRedirect: (choice: RedirectChoice) => void;
    onPick: (index: number) => void;
    onReply: (target: ReplyTarget) => void;
  }

  let { projectId, entry, related, refusal, onRedirect, onPick, onReply }: Props = $props();
  const { message } = $derived(entry);
  const widgets = $derived(widgetReferences(message.widgets));
  const thread = $derived(message.thread);
  const shaping = $derived(
    thread?.kind === "shaping" &&
      related !== undefined &&
      Object.hasOwn(related.shapings, thread.id)
      ? related.shapings[thread.id]
      : undefined,
  );
</script>

<li class="flex flex-col gap-1 py-2" data-message-id={message.id}>
  <div class="flex items-center gap-2 text-xs text-muted-foreground">
    <span class="font-medium text-foreground">
      {message.author === "user" ? "You" : "Orchestrator"}
    </span>
    <time datetime={message.at}>{messageTime(message.at)}</time>
    {#if thread?.kind === "change"}
      <ReferenceChip
        {projectId}
        label={related?.changes[thread.id]?.name ?? thread.id}
        reference={{ kind: "change", id: thread.id, version: 1 }}
        trackVersion={false}
      />
    {:else if thread?.kind === "shaping"}
      <ShapingLabel
        id={thread.id}
        title={shaping?.title ?? thread.id}
        status={shaping?.status ?? ""}
      />
    {/if}
  </div>
  <p class="text-sm"><RichText {projectId} text={message.text} /></p>
  {#if entry.question !== undefined}
    <QuestionChoices question={entry.question} {related} {refusal} {onPick} />
  {/if}
  {#each widgets as widget (widget.kind + "/" + widget.id)}
    {#if cardKind(widget) === "change"}
      <ChangeCard {projectId} reference={widget} {related} />
    {:else if cardKind(widget) === "request"}
      <RequestCard {projectId} reference={widget} />
    {:else if cardKind(widget) === "forge"}
      <ForgeCard {projectId} reference={widget} label={`#${widget.id}`} />
    {:else}
      <ReferenceChip {projectId} label={widget.id} reference={widget} />
    {/if}
  {/each}
  {#if message.author === "user"}
    <RoutingLine {projectId} {entry} {related} {refusal} {onRedirect} />
  {:else if thread !== undefined}
    <div>
      <Button variant="ghost" size="xs" onclick={() => onReply({ messageId: message.id, thread })}>
        Reply
      </Button>
    </div>
  {/if}
</li>
