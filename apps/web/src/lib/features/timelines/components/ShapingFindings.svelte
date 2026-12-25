<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { keyed, type ShapingFindingView } from "../domain.ts";

  interface Props {
    projectId: string;
    findings: readonly ShapingFindingView[];
  }

  let { projectId, findings }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-1 text-sm">
  <h3 id={uid} class="font-medium">Findings</h3>
  {#if findings.length === 0}
    <p class="text-muted-foreground">None</p>
  {:else}
    <ul class="flex flex-col gap-2">
      {#each findings as finding (finding.seq)}
        <li>
          <div class="flex items-start gap-2">
            <span class="min-w-0 break-words"><RichText {projectId} text={finding.claim} /></span>
            <Badge variant="secondary">{finding.status}</Badge>
          </div>
          {#each keyed(finding.evidence, (text) => text) as evidence (evidence.key)}
            <p class="font-mono text-xs break-all text-muted-foreground">
              <RichText {projectId} text={evidence.item} />
            </p>
          {/each}
        </li>
      {/each}
    </ul>
  {/if}
</section>
