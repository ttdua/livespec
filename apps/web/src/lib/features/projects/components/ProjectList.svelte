<script lang="ts">
  import { resolve } from "$app/paths";
  import type { ProjectRow } from "../server/project-rows.ts";

  const { projects }: { projects: ProjectRow[] } = $props();
</script>

<ul class="flex flex-col gap-3" aria-label="Projects">
  {#each projects as project (project.id)}
    <li class="flex flex-col gap-1 rounded-lg border p-3">
      <a
        class="font-medium underline-offset-4 hover:underline"
        href={resolve("/projects/[project]", { project: project.id })}
      >
        {project.repository}
      </a>
      <span class="text-sm text-muted-foreground">Connection: {project.connection}</span>
      <span class="font-mono text-sm text-muted-foreground">{project.clonePath}</span>
    </li>
  {/each}
</ul>
