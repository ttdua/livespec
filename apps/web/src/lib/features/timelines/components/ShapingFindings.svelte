<script lang="ts">
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { ShapingFindingView } from "../domain.ts";

  interface Props {
    findings: readonly ShapingFindingView[];
  }

  let { findings }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-1 text-sm">
  <h3 id={uid} class="font-medium">Findings</h3>
  {#if findings.length === 0}
    <p class="text-muted-foreground">None</p>
  {:else}
    <ul class="flex flex-col gap-2">
      {#each findings as finding, i (i)}
        <li>
          <div class="flex items-start gap-2">
            <span class="min-w-0 break-words">{finding.claim}</span>
            <Badge variant="secondary">{finding.status}</Badge>
          </div>
          {#each finding.evidence as evidence, n (n)}
            <p class="font-mono text-xs break-all text-muted-foreground">{evidence}</p>
          {/each}
        </li>
      {/each}
    </ul>
  {/if}
</section>
