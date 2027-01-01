<script lang="ts">
  import type { Snippet } from "svelte";
  import { TextDiff } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { SpecEntry } from "../domain.ts";
  import ScenarioCard from "./ScenarioCard.svelte";

  interface Props {
    projectId: string;
    entry: SpecEntry;
    comment: Snippet<[target: string, label: string]>;
  }

  let { projectId, entry, comment }: Props = $props();
  const uid = $props.id();
  const KINDS = {
    capability: "Capability",
    requirement: "Requirement",
    product: "Product",
    constraints: "Constraints",
    "glossary-term": "Glossary term",
    decision: "Decision",
  } as const;
  const MARKS = { new: "New", changed: "Changed", removed: "Removed" } as const;
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 rounded-lg border p-3">
  <div class="flex flex-wrap items-center gap-2">
    <span class="text-xs text-muted-foreground">{KINDS[entry.kind]}</span>
    <h5 id={uid} class="font-medium"><TextDiff diff={entry.title} {projectId} /></h5>
    <Badge variant="outline">{MARKS[entry.mark]}</Badge>
  </div>
  {#each entry.fields as field (field.label)}
    <div>
      <h6 class="text-xs text-muted-foreground">{field.label}</h6>
      <p><TextDiff diff={field.diff} {projectId} /></p>
    </div>
  {/each}
  {#if entry.target !== undefined}
    {@render comment(entry.target, entry.label)}
  {/if}
  {#each entry.scenarios as card (card.key)}
    <ScenarioCard {projectId} {card} {comment} />
  {/each}
</section>
