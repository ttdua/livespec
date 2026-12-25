<script lang="ts">
  import type { LiveItem } from "#lib/features/dialogs/index.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { RequestDialogView } from "../domain.ts";
  import EvidenceList from "./EvidenceList.svelte";

  interface Props {
    projectId: string;
    claims: RequestDialogView["claims"];
    live: LiveItem;
  }

  let { projectId, claims, live }: Props = $props();
  const uid = $props.id();
</script>

<section
  aria-labelledby={uid}
  aria-describedby="{uid}-advice"
  class="flex flex-col gap-2 rounded-lg border border-dashed p-3 text-sm"
>
  <div>
    <h3 id={uid} class="font-medium">Agent briefing</h3>
    <p id="{uid}-advice" class="text-xs text-muted-foreground">
      Advice from the agent, not a decision
    </p>
  </div>
  <ul class="flex flex-col gap-2">
    {#each claims as claim, i (i)}
      <li class="flex flex-col gap-1">
        <div class="break-words">
          <RichText {projectId} text={claim.text} />
          {#if !claim.supported}<Badge variant="destructive">unsupported</Badge>{/if}
        </div>
        {#if claim.evidence.length > 0}
          <EvidenceList {projectId} evidence={claim.evidence} {live} label="Claim evidence" />
        {/if}
      </li>
    {/each}
  </ul>
</section>
