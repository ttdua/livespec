<script lang="ts">
  import type { RequestDialogView } from "../domain.ts";
  import type { AnswerDraftHook } from "../requests.types.ts";
  import { useOutcomeFocus } from "../hooks/use-outcome-focus.svelte.ts";
  import type { ShownContentState } from "../hooks/use-shown-content.svelte.ts";
  import type { SubmitLock } from "../hooks/use-submit-lock.svelte.ts";
  import AnswerOptions from "./AnswerOptions.svelte";
  import RequestOutcome from "./RequestOutcome.svelte";

  interface Props {
    view: RequestDialogView;
    draft: AnswerDraftHook;
    lock: SubmitLock;
    shown: ShownContentState;
    stale: boolean;
    itemVersion: string;
    dialogKey: string;
    top: boolean;
  }

  let { view, draft, lock, shown, stale, itemVersion, dialogKey, top }: Props = $props();
  const focus = useOutcomeFocus();
</script>

<div class="flex max-h-[55%] shrink-0 flex-col border-t p-3">
  {#if view.answer.kind === "form"}
    <div class="flex min-h-0 flex-col" {@attach focus.form}>
      <AnswerOptions
        {view}
        mode={view.answer}
        {draft}
        {lock}
        {shown}
        {stale}
        {itemVersion}
        {dialogKey}
        {top}
      />
    </div>
  {:else}
    <RequestOutcome projectId={view.projectId} mode={view.answer} focus={focus.outcome} />
  {/if}
</div>
