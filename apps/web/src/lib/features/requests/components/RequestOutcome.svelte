<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { RichText } from "#lib/features/references/index.ts";
  import { messageTime } from "#lib/shared/domain/message-time.ts";
  import type { AnswerMode } from "../domain.ts";
  import CommentList from "./CommentList.svelte";

  interface Props {
    projectId: string;
    mode: Exclude<AnswerMode, { kind: "form" }>;
    focus: Attachment<HTMLElement>;
  }

  let { projectId, mode, focus }: Props = $props();
  const uid = $props.id();
  const TITLES = {
    answered: "Answered",
    withdrawn: "Withdrawn",
    "changes-requested": "Changes requested",
  } as const;
</script>

<section
  aria-labelledby={uid}
  tabindex="-1"
  {@attach focus}
  class="flex max-h-[40vh] flex-col gap-2 overflow-y-auto rounded-md text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
  {#if mode.kind === "awaiting"}
    <h3 id={uid} class="font-medium">Waiting for a revision</h3>
    <p class="break-words"><RichText {projectId} text={mode.notes} /></p>
    <CommentList {projectId} comments={mode.comments} label="Comments" />
  {:else}
    {const outcome = $derived(mode.outcome)}
    <div class="flex items-center gap-2">
      <h3 id={uid} class="font-medium">{TITLES[outcome.kind]}</h3>
      <time datetime={outcome.at} class="text-xs text-muted-foreground">
        {messageTime(outcome.at)}
      </time>
    </div>
    {#if outcome.kind === "withdrawn"}
      <p class="break-words"><RichText {projectId} text={outcome.reason} /></p>
    {:else}
      {#if outcome.kind === "answered"}
        <p class="break-words"><RichText {projectId} text={outcome.text} /></p>
      {/if}
      {#if outcome.notes !== ""}
        <div>
          <h4 class="text-xs text-muted-foreground">Notes</h4>
          <p class="break-words"><RichText {projectId} text={outcome.notes} /></p>
        </div>
      {/if}
      <CommentList {projectId} comments={outcome.comments} label="Comments" />
    {/if}
  {/if}
</section>
