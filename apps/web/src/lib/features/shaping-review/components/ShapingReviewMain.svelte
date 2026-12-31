<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import { earlierComments } from "#lib/features/requests/domain.ts";
  import { CommentBox, LostComments, type RequestViewProps } from "#lib/features/requests/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { changeNameIn } from "../domain/change-cards.ts";
  import { useShapingReview } from "../hooks/use-shaping-review.svelte.ts";
  import BriefFindings from "./BriefFindings.svelte";
  import DependencyGraph from "./DependencyGraph.svelte";
  import ProposedChangeCard from "./ProposedChangeCard.svelte";
  import ReplacedBrief from "./ReplacedBrief.svelte";

  let { view, draft, sending, shown }: RequestViewProps = $props();
  const uid = $props.id();
  const review = useShapingReview({
    request: () => view,
    draft: () => draft,
    sending: () => sending,
    shown: () => shown,
  });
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

{#if review.content?.content.kind === "replaced"}
  <ReplacedBrief projectId={review.content.projectId} briefing={review.content.content.briefing} />
{:else if review.content !== undefined}
  {const projectId = $derived(review.content.projectId)}
  {const content = $derived(review.content.content)}
  {const brief = $derived(content.brief)}
  {#if brief.decisions.length > 0}
    <section aria-labelledby="{uid}-decisions" class="text-sm">
      <h3 id="{uid}-decisions" class="font-medium">Your decisions</h3>
      <ul class="list-disc pl-5">
        {#each brief.decisions as decision, i (i)}
          <li class="break-words"><RichText {projectId} text={decision} /></li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if brief.noChangeReason !== undefined}
    <section aria-labelledby="{uid}-none" class="text-sm">
      <h3 id="{uid}-none" class="font-medium">No change</h3>
      <p class="break-words"><RichText {projectId} text={brief.noChangeReason} /></p>
      {#if review.noChangeNotice}
        <p class="text-muted-foreground">
          No change receives your notes. They stay on this review.
        </p>
      {/if}
    </section>
  {/if}
  {#if review.cards.length > 0}
    <section aria-labelledby="{uid}-changes" class="flex flex-col gap-2 text-sm">
      <h3 id="{uid}-changes" class="font-medium">Proposed changes</h3>
      {#if review.names.failed}
        <div role="alert" class="flex items-center gap-2">
          <p>The final names could not be read.</p>
          <Button variant="outline" size="xs" onclick={() => review.names.retry()}>Try again</Button
          >
        </div>
      {/if}
      {#each review.cards as card (card.key)}
        <ProposedChangeCard
          {projectId}
          {card}
          edits={content.closed || !answerable ? undefined : review.edits}
          locked={sending}
          issues={review.issues.get(card.index)}
          {comment}
        />
      {/each}
    </section>
  {/if}
  <DependencyGraph levels={review.graph} />
  {#if brief.amendments.length > 0}
    <section aria-labelledby="{uid}-amendments" class="flex flex-col gap-2 text-sm">
      <h3 id="{uid}-amendments" class="font-medium">Amended changes</h3>
      {#each brief.amendments as amendment (amendment.changeId)}
        <div>
          <h4 class="font-medium break-all">
            {changeNameIn(content.changeNames)(amendment.changeId)}
          </h4>
          <p class="break-words whitespace-pre-wrap">
            <RichText {projectId} text={amendment.note} />
          </p>
          {#if amendment.covers.length > 0}
            <p class="text-xs text-muted-foreground">
              Covers {amendment.covers.map((issue) => `#${issue}`).join(", ")}
            </p>
          {/if}
        </div>
      {/each}
    </section>
  {/if}
  <BriefFindings {projectId} findings={content.findings} />
  {#if answerable && review.targets !== undefined}
    <LostComments targets={review.targets} {draft} locked={sending} />
  {/if}
{:else if !answerable}
  <p class="text-sm text-muted-foreground">
    {review.failed ? "The content could not be read." : "Loading the content…"}
  </p>
{/if}
