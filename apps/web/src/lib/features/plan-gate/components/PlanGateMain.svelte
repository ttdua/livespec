<script lang="ts">
  import { CONTENT_COPY } from "#lib/features/requests/domain.ts";
  import type { RequestViewProps } from "#lib/features/requests/index.ts";
  import { usePlanGate } from "../hooks/use-plan-gate.svelte.ts";
  import Attention from "./Attention.svelte";
  import Coverage from "./Coverage.svelte";
  import PlanUnitCard from "./PlanUnitCard.svelte";
  import UnitOrder from "./UnitOrder.svelte";

  let { view, draft, sending, shown }: RequestViewProps = $props();
  const uid = $props.id();
  const gate = usePlanGate({
    request: () => view,
    draft: () => draft,
    sending: () => sending,
    shown: () => shown,
  });
  const answerable = $derived(view.answer.kind === "form");
</script>

{#if gate.content !== undefined}
  {const content = $derived(gate.content)}
  {#if content.changedSince === "asked"}
    <p class="rounded-lg bg-muted px-3 py-2 text-sm">
      The plan changed after the question was asked. You see the newest plan.
    </p>
  {:else if content.changedSince === "answered"}
    <p class="rounded-lg bg-muted px-3 py-2 text-sm">
      The plan changed after this answer. You see the newest plan.
    </p>
  {/if}
  <Attention items={content.attention} />
  <UnitOrder levels={gate.levels} />
  <section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
    <h3 id={uid} class="font-medium">Units</h3>
    {#each content.units as unit (unit.id)}
      <PlanUnitCard
        {unit}
        edits={content.closed || !answerable ? undefined : gate.edits}
        locked={sending}
      />
    {/each}
  </section>
  <Coverage coverage={content.coverage} gaps={content.gaps} hasDelta={content.hasDelta} />
{:else if !answerable}
  <p class="text-sm text-muted-foreground">
    {gate.failed ? CONTENT_COPY.failed : CONTENT_COPY.loading}
  </p>
{/if}
