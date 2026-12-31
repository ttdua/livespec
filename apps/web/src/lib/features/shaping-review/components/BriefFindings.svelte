<script lang="ts">
  import type { Finding } from "@livespec/shapings";
  import { RichText } from "#lib/features/references/index.ts";
  import { evidenceText } from "#lib/features/timelines/domain.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";

  interface Props {
    projectId: string;
    findings: readonly Finding[];
  }

  let { projectId, findings }: Props = $props();
  const uid = $props.id();
</script>

{#if findings.length > 0}
  <section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
    <h3 id={uid} class="font-medium">Findings</h3>
    <ul class="flex flex-col gap-2">
      {#each findings as finding (finding.seq)}
        <li class="flex flex-col gap-1">
          <p class="break-words">
            <Badge variant="outline">{finding.status}</Badge>
            <RichText {projectId} text={finding.claim} />
          </p>
          {#each finding.evidence as evidence, i (i)}
            <p class="text-xs break-all text-muted-foreground">{evidenceText(evidence)}</p>
            {#if evidence.kind === "command" && evidence.output !== ""}
              <pre class="overflow-x-auto text-xs">{evidence.output}</pre>
            {/if}
          {/each}
        </li>
      {/each}
    </ul>
  </section>
{/if}
