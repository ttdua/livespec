<script lang="ts">
  import { useMcpOptIn } from "../hooks/use-mcp-opt-in.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import ProjectMcpRow from "./ProjectMcpRow.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const optIn = useMcpOptIn(() => view.project.id);
</script>

<section class="flex flex-col gap-3" aria-labelledby="mcp-title">
  <h3 id="mcp-title" class="text-lg font-medium">MCP servers</h3>
  <ul class="flex flex-col gap-3">
    {#each view.mcp as server (server.name)}
      <ProjectMcpRow projectId={view.project.id} {server} form={optIn.row(server.name)} />
    {:else}
      <li class="text-muted-foreground text-sm">No servers in the library.</li>
    {/each}
  </ul>
</section>
