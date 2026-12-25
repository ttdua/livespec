<script lang="ts">
  import { useSkillSetting } from "../hooks/use-skill-setting.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import ProjectSkillRow from "./ProjectSkillRow.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const skills = useSkillSetting(() => view.project.id);
</script>

<section class="flex flex-col gap-3" aria-labelledby="skills-title">
  <h3 id="skills-title" class="text-lg font-medium">Skills</h3>
  <ul class="flex flex-col gap-3">
    {#each view.skills as entry (entry.skill.name)}
      <ProjectSkillRow
        projectId={view.project.id}
        skill={entry.skill}
        setting={entry.setting}
        form={skills.row(entry.skill.name)}
      />
    {:else}
      <li class="text-muted-foreground text-sm">No skills in the library.</li>
    {/each}
  </ul>
</section>
