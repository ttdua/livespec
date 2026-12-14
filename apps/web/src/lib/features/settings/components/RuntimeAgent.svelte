<script lang="ts">
  import { SESSION_ROLES } from "@livespec/contracts";
  import type { RuntimeView } from "@livespec/mcp-library";
  import { ALL_ROLES, FLAGGED_HINT, NOT_REPORTED } from "../domain/copy.ts";
  import { formatTime } from "../domain/format.ts";
  import RuntimeDenialRow from "./RuntimeDenialRow.svelte";
  import RuntimeUnmatched from "./RuntimeUnmatched.svelte";

  interface Props {
    projectId: string;
    agentId: string;
    runtime: RuntimeView;
  }

  let { projectId, agentId, runtime }: Props = $props();
  const roles = ["all", ...SESSION_ROLES];
</script>

<div class="flex flex-col gap-2 rounded-lg border p-3" aria-label="Agent {agentId}">
  <h4 class="text-sm font-medium">
    {agentId}
    <span class="text-muted-foreground font-normal">
      {runtime.reportedAt === null ? NOT_REPORTED : `reported ${formatTime(runtime.reportedAt)}`}
    </span>
  </h4>
  <ul class="flex flex-col gap-2">
    {#each runtime.servers as server (server.name)}
      <RuntimeDenialRow
        {projectId}
        {agentId}
        kind="server"
        name={server.name}
        deniedFor={server.deniedFor}
        hint={server.flagged ? FLAGGED_HINT : undefined}
        detail={server.tools.join(", ")}
        {roles}
        allLabel={ALL_ROLES}
      />
    {/each}
    {#each runtime.tools as tool (tool.name)}
      <RuntimeDenialRow
        {projectId}
        {agentId}
        kind="tool"
        name={tool.name}
        deniedFor={tool.deniedFor}
        {roles}
        allLabel={ALL_ROLES}
      />
    {/each}
  </ul>
  <RuntimeUnmatched {projectId} {agentId} denials={runtime.unmatched} />
</div>
