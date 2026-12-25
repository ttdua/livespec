<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import { messageTime } from "#lib/shared/domain/message-time.ts";
  import type { AnswerMode } from "../domain.ts";

  interface Props {
    projectId: string;
    mode: Exclude<AnswerMode, { kind: "form" }>;
  }

  let { projectId, mode }: Props = $props();
  const uid = $props.id();
  const TITLES = {
    answered: "Answered",
    withdrawn: "Withdrawn",
    "changes-requested": "Changes requested",
  } as const;
</script>

<section aria-labelledby={uid} class="flex max-h-[40vh] flex-col gap-2 overflow-y-auto text-sm">
  {#if mode.kind === "awaiting"}
    <h3 id={uid} class="font-medium">Waiting for a revision</h3>
    <p class="break-words"><RichText {projectId} text={mode.notes} /></p>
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
    {/if}
  {/if}
</section>
