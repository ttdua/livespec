<script lang="ts">
  import type { LiveItem } from "#lib/features/dialogs/index.ts";
  import { plainText } from "#lib/features/references/domain.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import * as Collapsible from "#lib/shared/components/ui/collapsible/index.ts";
  import { outcomeLabel, type EarlierRound } from "../domain.ts";
  import CommentList from "./CommentList.svelte";
  import EvidenceList from "./EvidenceList.svelte";

  interface Props {
    projectId: string;
    rounds: readonly EarlierRound[];
    live: LiveItem;
  }

  let { projectId, rounds, live }: Props = $props();
</script>

<Collapsible.Root class="rounded-lg border text-sm">
  <Collapsible.Trigger class="w-full px-3 py-2 text-left font-medium hover:bg-muted">
    Earlier rounds
  </Collapsible.Trigger>
  <Collapsible.Content class="divide-y border-t">
    {#each rounds as round (round.round)}
      <section aria-label="Round {round.round}" class="flex flex-col gap-2 p-3">
        <h3 class="font-medium">Round {round.round}</h3>
        <p class="break-words"><RichText {projectId} text={round.ask} /></p>
        <p class="break-words text-muted-foreground">
          <RichText {projectId} text={round.whyNow} />
        </p>
        {#if round.evidence.length > 0}
          <EvidenceList
            {projectId}
            evidence={round.evidence}
            {live}
            label="Round {round.round} evidence"
          />
        {/if}
        <ul aria-label="Round {round.round} options" class="list-disc pl-5">
          {#each round.options as option (option.id)}
            <li class="break-words">
              {plainText(option.label)}
              {#if option.recommended}<Badge variant="secondary">recommended</Badge>{/if}
              <span class="block text-xs text-muted-foreground">
                <RichText {projectId} text={option.consequence} />
              </span>
            </li>
          {/each}
        </ul>
        <p class="break-words">
          <span class="font-medium">{outcomeLabel(round.outcome.kind)}</span>
          <RichText {projectId} text={round.outcome.notes} />
        </p>
        <CommentList
          {projectId}
          comments={round.outcome.comments}
          label="Round {round.round} comments"
        />
      </section>
    {/each}
  </Collapsible.Content>
</Collapsible.Root>
