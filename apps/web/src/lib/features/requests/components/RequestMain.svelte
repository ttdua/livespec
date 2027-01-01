<script lang="ts">
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { ScrollArea } from "#lib/shared/components/ui/scroll-area/index.ts";
  import { liveItem } from "../domain.ts";
  import { useAnswerDraft } from "../hooks/use-answer-draft.svelte.ts";
  import { useDiscussion } from "../hooks/use-discussion.svelte.ts";
  import { useRequestPanel } from "../hooks/use-request-panel.svelte.ts";
  import { useShownContent } from "../hooks/use-shown-content.svelte.ts";
  import { useSubmitLock } from "../hooks/use-submit-lock.svelte.ts";
  import { briefingShown, requestView } from "../request-views.ts";
  import AnswerArea from "./AnswerArea.svelte";
  import Briefing from "./Briefing.svelte";
  import Discussion from "./Discussion.svelte";
  import EarlierRounds from "./EarlierRounds.svelte";
  import EvidenceList from "./EvidenceList.svelte";
  import RequestHeader from "./RequestHeader.svelte";

  let { item, stale, dialogKey, latest, top }: MainPanelProps = $props();
  const uid = $props.id();
  const panel = useRequestPanel({ item: () => item, latest: () => latest });
  const draft = useAnswerDraft(
    () => item.ref.id,
    () => panel.view?.answer,
  );
  const lock = useSubmitLock();
  const shown = useShownContent();
  const message = useDiscussion(() => item.ref.id, uid, lock);
  const live = liveItem(
    () => item.version,
    () => latest,
  );
</script>

{#if panel.ready && panel.view !== undefined}
  {const view = $derived(panel.view)}
  {const registered = $derived(requestView(view.kind))}
  <ScrollArea class="min-h-0 flex-1">
    <div class="flex flex-col gap-4 p-4">
      {#if view.earlier.length > 0}
        <EarlierRounds projectId={view.projectId} rounds={view.earlier} {live} />
      {/if}
      <RequestHeader
        projectId={view.projectId}
        kind={view.kind}
        header={view.header}
        {live}
        now={panel.now}
      />
      <h2 class="text-lg font-medium break-words">
        <RichText projectId={view.projectId} text={view.ask} />
      </h2>
      <section aria-labelledby="{uid}-why" class="text-sm">
        <h3 id="{uid}-why" class="font-medium">Why now</h3>
        <p class="break-words"><RichText projectId={view.projectId} text={view.whyNow} /></p>
      </section>
      <section aria-labelledby="{uid}-evidence" class="flex flex-col gap-1 text-sm">
        <h3 id="{uid}-evidence" class="font-medium">Evidence</h3>
        {#if view.evidence.length > 0}
          <EvidenceList
            projectId={view.projectId}
            evidence={view.evidence}
            {live}
            label="Evidence"
          />
        {:else}
          <p class="text-muted-foreground">None</p>
        {/if}
      </section>
      {#if registered === undefined}
        <p class="rounded-lg bg-muted px-3 py-2 text-sm">
          This request has no view of its own yet. Check the evidence before you answer.
        </p>
      {:else if registered.Main !== undefined}
        <registered.Main {view} {draft} {stale} {shown} sending={lock.sending === "answer"} />
      {/if}
      {#if briefingShown(registered, view.claims.length)}
        <Briefing projectId={view.projectId} claims={view.claims} {live} />
      {/if}
      <Discussion
        projectId={view.projectId}
        requestId={view.id}
        thread={panel.discussion}
        {message}
        closed={view.answer.kind === "closed"}
      />
    </div>
  </ScrollArea>
  <AnswerArea {view} {draft} {lock} {shown} {stale} itemVersion={item.version} {dialogKey} {top} />
{:else if panel.failed}
  <p role="alert" class="p-4 text-destructive">Request unavailable</p>
{:else}
  <p class="p-4 text-muted-foreground">Loading…</p>
{/if}
