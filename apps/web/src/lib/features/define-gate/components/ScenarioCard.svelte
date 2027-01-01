<script lang="ts">
  import type { Snippet } from "svelte";
  import { RichText, TextDiff } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { ScenarioCard } from "../domain.ts";

  interface Props {
    projectId: string;
    card: ScenarioCard;
    comment: Snippet<[target: string, label: string]>;
  }

  let { projectId, card, comment }: Props = $props();
  const uid = $props.id();
  const STATES = { same: "Unchanged", new: "New", changed: "Changed", removed: "Removed" } as const;
  const lines = $derived([
    ["WHEN", card.whenLines],
    ["THEN", card.thenLines],
  ] as const);
</script>

<section aria-labelledby={uid} class="flex flex-col gap-1 rounded-md bg-muted/50 p-2">
  <div class="flex flex-wrap items-center gap-2">
    <h6 id={uid} class="font-medium break-words">
      Scenario <RichText {projectId} text={card.name} />
    </h6>
    <Badge variant="outline">{STATES[card.state]}</Badge>
  </div>
  <ul class="flex flex-col gap-0.5">
    {#each lines as [keyword, diffs] (keyword)}
      {#each diffs as diff, i (i)}
        <li class="break-words"><strong>{keyword}</strong> <TextDiff {diff} {projectId} /></li>
      {/each}
    {/each}
  </ul>
  {#if card.target !== undefined}
    {@render comment(card.target, card.name)}
  {/if}
</section>
