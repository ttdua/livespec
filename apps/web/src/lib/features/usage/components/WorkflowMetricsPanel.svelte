<script lang="ts">
  import type { WorkflowMetrics } from "@livespec/usage";
  import { metricGroups } from "../domain/metric-groups.ts";

  interface Props {
    metrics: WorkflowMetrics;
  }

  let { metrics }: Props = $props();
  const groups = $derived(metricGroups(metrics));
</script>

<div class="grid gap-6 md:grid-cols-2">
  {#each groups as group (group.title)}
    <section aria-labelledby={`metrics-${group.title}`.replaceAll(" ", "-")}>
      <h3 id={`metrics-${group.title}`.replaceAll(" ", "-")} class="mb-2 font-medium">
        {group.title}
      </h3>
      <dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        {#each group.rows as row (row.label)}
          <dt>{row.label}</dt>
          <dd class="tabular-nums">{row.value}</dd>
        {/each}
      </dl>
    </section>
  {/each}
</div>
