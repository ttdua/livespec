<script lang="ts">
  import type { ProjectSettingsView } from "../settings.types.ts";
  import RuntimeAgent from "./RuntimeAgent.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
</script>

<section class="flex flex-col gap-3" aria-labelledby="runtime-title">
  <h3 id="runtime-title" class="text-lg font-medium">Runtime tools</h3>
  {#each view.runtime as entry (entry.agentId)}
    <RuntimeAgent projectId={view.project.id} agentId={entry.agentId} runtime={entry.view} />
  {:else}
    <p class="text-muted-foreground text-sm">No agents in the worker pool.</p>
  {/each}
</section>
