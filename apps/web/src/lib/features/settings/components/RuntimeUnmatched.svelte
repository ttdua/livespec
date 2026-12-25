<script lang="ts">
  import type { Denial } from "@livespec/mcp-library";
  import { useRuntimeDenial } from "../hooks/use-runtime-denial.svelte.ts";
  import RuntimeUnmatchedRow from "./RuntimeUnmatchedRow.svelte";

  interface Props {
    projectId: string;
    agentId: string;
    denials: readonly Denial[];
  }

  let { projectId, agentId, denials }: Props = $props();
  const denial = useRuntimeDenial(() => projectId);
</script>

{#if denials.length > 0}
  <div class="flex flex-col gap-1 text-sm">
    <h5 class="text-xs font-medium">Denials that match nothing reported</h5>
    <ul>
      {#each denials as entry (`${entry.kind}:${entry.name}:${entry.role ?? "all"}`)}
        <RuntimeUnmatchedRow
          {projectId}
          {agentId}
          {entry}
          form={denial.unmatched(agentId, entry.kind, entry.name, entry.role)}
        />
      {/each}
    </ul>
  </div>
{/if}
