<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { RULES_FALLBACK } from "../domain/copy.ts";
  import { useDeciders } from "../hooks/use-deciders.svelte.ts";
  import DeciderForm from "./DeciderForm.svelte";
  import DeciderRow from "./DeciderRow.svelte";
  import ReviewerIndependenceForm from "./ReviewerIndependenceForm.svelte";
  import StrategyForm from "./StrategyForm.svelte";

  const deciders = useDeciders();
  const listing = $derived(await deciders.listing);
  const editor = $derived(deciders.editor);
</script>

<section class="flex flex-col gap-3" aria-labelledby="deciders-title">
  <h2 {@attach deciders.heading} id="deciders-title" tabindex="-1" class="text-lg font-medium">
    Deciders
  </h2>
  {#if deciders.notice !== undefined}
    <p role="alert" class="text-destructive text-sm">{deciders.notice}</p>
  {/if}
  <ol class="flex flex-col gap-3">
    {#each listing.entries as entry, i (entry.id)}
      <DeciderRow {deciders} {entry} first={i === 0} last={i === listing.entries.length - 1} />
    {/each}
    <li class="text-muted-foreground rounded-lg border p-3 text-sm" aria-label="rules">
      {RULES_FALLBACK}
    </li>
  </ol>
  {#if editor !== undefined}
    {#key editor.key}
      <div {@attach deciders.reveal} class="flex flex-col items-start gap-2 rounded-lg border p-3">
        <h3 class="text-sm font-medium">Edit {editor.entry.id}</h3>
        <DeciderForm form={editor.form} entry={editor.entry} />
        <Button type="button" size="xs" variant="outline" onclick={deciders.close}>Close</Button>
      </div>
    {/key}
  {/if}
  <details>
    <summary class="cursor-pointer text-sm font-medium underline">Add a decider</summary>
    <DeciderForm form={deciders.add} />
  </details>
  <StrategyForm form={deciders.strategy} strategy={listing.strategy} />
  <ReviewerIndependenceForm />
</section>
