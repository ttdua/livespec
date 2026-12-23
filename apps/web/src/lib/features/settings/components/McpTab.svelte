<script lang="ts">
  import { transportSummary } from "../domain/format.ts";
  import { useMcpLibrary } from "../hooks/use-mcp-library.svelte.ts";
  import McpCheckResult from "./McpCheckResult.svelte";
  import McpCheckForm from "./McpCheckForm.svelte";
  import McpRemoveForm from "./McpRemoveForm.svelte";
  import McpServerForm from "./McpServerForm.svelte";

  const mcp = useMcpLibrary();
  const servers = $derived(await mcp.servers);
</script>

<section class="flex flex-col gap-3" aria-labelledby="mcp-title">
  <h2 id="mcp-title" class="text-lg font-medium">MCP servers</h2>
  <ul class="flex flex-col gap-3">
    {#each servers as server (server.name)}
      <li class="flex flex-col gap-2 rounded-lg border p-3" aria-label={server.name}>
        <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
          <strong>{server.name}</strong>
          <span>{server.transport.kind}</span>
          <span class="text-muted-foreground">{transportSummary(server.transport)}</span>
          <span>{server.variables.length === 0 ? "No variables" : server.variables.join(", ")}</span
          >
        </div>
        <McpCheckResult check={server.check} />
        <div class="flex flex-wrap items-start gap-3">
          <McpCheckForm form={mcp.check(server.name)} name={server.name} />
          <McpRemoveForm form={mcp.remove(server.name)} name={server.name} />
        </div>
        <details>
          <summary class="cursor-pointer text-xs underline">Edit {server.name}</summary>
          <McpServerForm form={mcp.edit(server.name)} {server} />
        </details>
      </li>
    {:else}
      <li class="text-muted-foreground text-sm">No servers yet.</li>
    {/each}
  </ul>
  <details>
    <summary class="cursor-pointer text-sm font-medium underline">Add a server</summary>
    <McpServerForm form={mcp.add} />
  </details>
</section>
