<script lang="ts">
  import { useProjectSettings } from "../hooks/use-project-settings.svelte.ts";
  import MaintenanceSection from "./MaintenanceSection.svelte";
  import PackSection from "./PackSection.svelte";
  import ProjectModelsSection from "./ProjectModelsSection.svelte";
  import ProjectMcpSection from "./ProjectMcpSection.svelte";
  import ProjectSkillsSection from "./ProjectSkillsSection.svelte";
  import RuntimeToolsSection from "./RuntimeToolsSection.svelte";
  import WritableFoldersSection from "./WritableFoldersSection.svelte";

  interface Props {
    projectId: string;
  }

  let { projectId }: Props = $props();
  const settings = useProjectSettings(() => projectId);
  const view = $derived(await settings.view);
</script>

<div class="flex flex-col gap-8">
  <h2 class="text-xl font-semibold">Settings</h2>
  {#key view.project.id}
    <PackSection {view} />
    <ProjectModelsSection {view} />
    <ProjectSkillsSection {view} />
    <ProjectMcpSection {view} />
    <RuntimeToolsSection {view} />
    <WritableFoldersSection {view} />
    <MaintenanceSection {view} />
  {/key}
</div>
