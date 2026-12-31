<script lang="ts">
  import { untrack } from "svelte";
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { plainText } from "#lib/features/references/domain.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import * as RadioGroup from "#lib/shared/components/ui/radio-group/index.ts";
  import { Textarea } from "#lib/shared/components/ui/textarea/index.ts";
  import { answerChoices, type AnswerMode, type RequestDialogView } from "../domain.ts";
  import { requestView } from "../request-views.ts";
  import type { AnswerDraftHook } from "../requests.types.ts";
  import { useAnswerForm } from "../hooks/use-answer-form.svelte.ts";
  import { useRefusalFocus } from "../hooks/use-refusal-focus.svelte.ts";
  import type { ShownContentState } from "../hooks/use-shown-content.svelte.ts";
  import type { SubmitLock } from "../hooks/use-submit-lock.svelte.ts";
  import { useSubmitShortcut } from "../hooks/use-submit-shortcut.svelte.ts";

  interface Props {
    view: RequestDialogView;
    mode: Extract<AnswerMode, { kind: "form" }>;
    draft: AnswerDraftHook;
    lock: SubmitLock;
    shown: ShownContentState;
    stale: boolean;
    itemVersion: string;
    dialogKey: string;
    top: boolean;
  }

  let { view, mode, draft, lock, shown, stale, itemVersion, dialogKey, top }: Props = $props();
  const uid = $props.id();
  const dialogs = getDialogStack();
  let element = $state<HTMLFormElement | null>(null);
  const focus = useRefusalFocus({ form: () => element, answer: () => answer });
  const answer = useAnswerForm({
    refused: () => focus.refused(),
    view: () => view,
    draft: untrack(() => draft),
    lock: untrack(() => lock),
    shown: untrack(() => shown),
    hasMain: () => requestView(view.kind)?.Main !== undefined,
    stale: () => stale,
    itemVersion: () => itemVersion,
    instance: uid,
  });
  const fields = $derived(answer.form.fields);
  const choices = $derived(answerChoices(mode));
  const chosen = $derived(choices.find((c) => c.value === draft.value.choice));
  useSubmitShortcut({ scope: () => dialogKey, top: () => top, form: () => element });
</script>

{#snippet issues(id: string, messages: readonly string[])}
  <div {id} role="alert" class="text-xs text-destructive empty:-mt-2">
    {#each messages as message (message)}<p>{message}</p>{/each}
  </div>
{/snippet}

<form
  bind:this={element}
  {...answer.form}
  onsubmit={focus.submitted}
  {@attach answer.submits}
  class="flex min-h-0 flex-col gap-2 text-sm"
>
  <input {...fields.id.as("hidden", view.id)} />
  <input {...fields.choice.as("hidden", draft.value.choice ?? "")} />
  <input {...fields.ownAnswer.as("hidden", draft.value.ownAnswer)} />
  <input {...fields.notes.as("hidden", draft.value.notes)} />
  <input {...fields.contentVersion.as("hidden", view.contentVersion)} />
  <input {...fields.proposal.as("hidden", answer.additions.proposal)} />
  {#each answer.additions.comments as comment, i (i)}
    {const field = $derived(fields.comments[i])}
    {#if field !== undefined}
      <input {...field.target.as("hidden", comment.target)} />
      <input {...field.text.as("hidden", comment.text)} />
      {#if comment.label !== undefined}
        <input {...field.label.as("hidden", comment.label)} />
      {/if}
    {/if}
  {/each}

  <div class="flex min-h-0 flex-col gap-2 overflow-y-auto p-1">
    <div class="max-h-[40vh] min-h-16 shrink overflow-y-auto p-1">
      <RadioGroup.Root
        aria-label="Answer"
        aria-describedby="{uid}-choice"
        readonly={answer.sending}
        value={draft.value.choice ?? ""}
        onValueChange={(value) => draft.choose(value)}
      >
        {#each choices as choice, n (choice.value)}
          {const id = $derived(`${uid}-radio-${n}`)}
          <div class="flex items-start gap-2">
            <RadioGroup.Item
              value={choice.value}
              {id}
              aria-labelledby="{id}-label"
              aria-describedby="{id}-about"
              class="mt-0.5"
            />
            <div class="min-w-0 flex-1 break-words">
              <label id="{id}-label" for={id} class="font-medium">{plainText(choice.label)}</label>
              <span id="{id}-about">
                {#if choice.recommended}<Badge variant="secondary">recommended</Badge>{/if}
                {#if choice.requiresNotes}<Badge variant="outline">Needs notes</Badge>{/if}
                {#if choice.consequence !== ""}
                  <span class="block text-xs text-muted-foreground">
                    <RichText projectId={view.projectId} text={choice.consequence} />
                  </span>
                {/if}
              </span>
            </div>
          </div>
        {/each}
      </RadioGroup.Root>
    </div>
    {@render issues(`${uid}-choice`, answer.issues("choice"))}

    {#if draft.value.choice === "own"}
      <Textarea
        aria-label="Your answer"
        class="max-h-24 min-h-10 shrink-0"
        data-field="ownAnswer"
        aria-required="true"
        aria-describedby="{uid}-own"
        aria-invalid={answer.issues("ownAnswer").length > 0}
        readonly={answer.sending}
        value={draft.value.ownAnswer}
        oninput={(e) => draft.setOwnAnswer(e.currentTarget.value)}
      />
    {/if}
    {@render issues(`${uid}-own`, answer.issues("ownAnswer"))}

    <label for="{uid}-notes-field" class="shrink-0 font-medium">Notes</label>
    <Textarea
      id="{uid}-notes-field"
      data-field="notes"
      class="max-h-24 min-h-10 shrink-0"
      aria-required={chosen?.requiresNotes === true}
      aria-describedby="{uid}-notes"
      aria-invalid={answer.issues("notes").length > 0}
      readonly={answer.sending}
      value={draft.value.notes}
      oninput={(e) => draft.setNotes(e.currentTarget.value)}
    />
    {@render issues(`${uid}-notes`, answer.issues("notes"))}
  </div>

  {#if draft.saveFailed}
    <p role="status" class="text-xs text-muted-foreground">The draft is not saved</p>
  {/if}
  <div
    id="{uid}-version"
    role="alert"
    tabindex="-1"
    data-field="message"
    class="rounded-md text-xs text-destructive outline-none empty:-mt-2 focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    {#each answer.formIssues as message (message)}<p>{message}</p>{/each}
  </div>

  <div id="{uid}-content" role="status" class="shrink-0 text-xs text-muted-foreground empty:-mt-2">
    {#if answer.block !== undefined}<p>{answer.block}</p>{/if}
    {#if answer.hint !== undefined}<p>{answer.hint}</p>{/if}
  </div>

  <div class="flex shrink-0 items-center justify-between gap-2">
    <div class="flex min-w-0 items-center gap-2">
      {#if mode.later}
        <Button
          variant="outline"
          aria-describedby="{uid}-later"
          aria-disabled={answer.sending}
          class="aria-disabled:opacity-50"
          onclick={() => (answer.sending ? undefined : dialogs.closeTop())}
        >
          Answer later
        </Button>
      {/if}
      {#if view.kind === "question"}
        <p id="{uid}-later" class="min-w-0 text-xs break-words text-muted-foreground">
          <RichText projectId={view.projectId} text={view.onLater} />
        </p>
      {/if}
    </div>
    <Button
      type="submit"
      aria-describedby="{uid}-version {uid}-content"
      aria-disabled={answer.blocked}
      disabled={(answer.outdated || answer.block !== undefined) && !answer.sending}
      class="aria-disabled:opacity-50"
    >
      Submit answer
    </Button>
  </div>
</form>
