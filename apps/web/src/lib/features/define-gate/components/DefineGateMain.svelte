<script lang="ts">
  import { CommentBox, LostComments, type RequestViewProps } from "#lib/features/requests/index.ts";
  import { earlierComments } from "#lib/features/requests/domain.ts";
  import { useDefineGate } from "../hooks/use-define-gate.svelte.ts";
  import ChangeDocument from "./ChangeDocument.svelte";
  import SpecDelta from "./SpecDelta.svelte";

  let { view, draft, sending, shown }: RequestViewProps = $props();
  const gate = useDefineGate({ request: () => view, shown: () => shown });
  const answerable = $derived(view.answer.kind === "form");
</script>

{#snippet comment(target: string, label: string)}
  <CommentBox
    {target}
    {label}
    {draft}
    locked={sending}
    closed={!answerable}
    earlier={earlierComments(view.earlier, target)}
  />
{/snippet}

{#if gate.content !== undefined}
  {#if gate.content.editedSinceAsked}
    <p class="rounded-lg bg-muted px-3 py-2 text-sm">
      The spec was edited after the question was asked. You see the newest version.
    </p>
  {/if}
  {#if gate.content.newerThanAnswer}
    <p class="rounded-lg bg-muted px-3 py-2 text-sm">
      The spec was edited after this answer. You see the newest version.
    </p>
  {/if}
  <ChangeDocument projectId={gate.content.projectId} document={gate.content.document} />
  <SpecDelta projectId={gate.content.projectId} delta={gate.content.delta} {comment} />
  {#if answerable && gate.targets !== undefined}
    <LostComments targets={gate.targets} {draft} locked={sending} />
  {/if}
{:else if !answerable}
  <p class="text-sm text-muted-foreground">
    {gate.failed ? "The content could not be read." : "Loading the content…"}
  </p>
{/if}
