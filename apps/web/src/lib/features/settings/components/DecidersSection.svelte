<script lang="ts">
  import { RULES_FALLBACK } from "../domain/copy.ts";
  import { useDeciders } from "../hooks/use-deciders.svelte.ts";
  import DeciderForm from "./DeciderForm.svelte";
  import DeciderRow from "./DeciderRow.svelte";
  import ReviewerIndependenceForm from "./ReviewerIndependenceForm.svelte";
  import StrategyForm from "./StrategyForm.svelte";

  const deciders = useDeciders();
  const listing = $derived(await deciders.listing);
</script>

<section class="flex flex-col gap-3" aria-labelledby="deciders-title">
  <h2 id="deciders-title" class="text-lg font-medium">Deciders</h2>
  <ol class="flex flex-col gap-3">
    {#each listing.entries as entry, i (entry.id)}
      <DeciderRow {deciders} {entry} first={i === 0} last={i === listing.entries.length - 1} />
    {/each}
    <li class="text-muted-foreground rounded-lg border p-3 text-sm" aria-label="rules">
      {RULES_FALLBACK}
    </li>
  </ol>
  <details>
    <summary class="cursor-pointer text-sm font-medium underline">Add a decider</summary>
    <DeciderForm form={deciders.add} />
  </details>
  <StrategyForm form={deciders.strategy} strategy={listing.strategy} />
  <ReviewerIndependenceForm />
</section>
