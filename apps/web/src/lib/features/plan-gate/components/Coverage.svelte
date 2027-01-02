<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import type { PlanGateView } from "../domain.ts";

  interface Props {
    coverage: PlanGateView["coverage"];
    gaps: number;
    hasDelta: boolean;
  }

  let { coverage, gaps, hasDelta }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
  <h3 id={uid} class="font-medium">Coverage</h3>
  {#if !hasDelta}
    <p>This change has no spec change to cover.</p>
  {:else}
    <p>{gaps === 1 ? "1 gap" : `${gaps} gaps`}</p>
    {#each coverage as requirement, i (i)}
      <div>
        <h4 class="font-medium break-words">{requirement.requirement}</h4>
        <ul class="list-disc pl-5">
          {#each requirement.scenarios as scenario, j (j)}
            <li class="break-words">
              <span>{scenario.name}:</span>
              {#if scenario.units.length === 0}
                <span class="font-medium text-destructive">
                  <CircleAlertIcon class="inline size-4" aria-hidden="true" />
                  Not covered
                </span>
              {:else}
                <span class="text-muted-foreground">{scenario.units.join(", ")}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  {/if}
</section>
