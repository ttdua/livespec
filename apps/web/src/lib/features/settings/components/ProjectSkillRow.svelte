<script lang="ts">
  import { PHASE_KINDS, SESSION_ROLES } from "@livespec/contracts";
  import type { ProjectSkillSetting, SkillRecord } from "@livespec/skills";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { ALL_PHASES, ALL_ROLES } from "../domain/copy.ts";
  import { limitText } from "../domain/format.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { SkillSettingForm } from "../hooks/use-skill-setting.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import LimitPicker from "./LimitPicker.svelte";

  interface Props {
    projectId: string;
    skill: SkillRecord;
    setting: ProjectSkillSetting;
    form: SkillSettingForm;
  }

  let { projectId, skill, setting, form }: Props = $props();
</script>

<li class="rounded-lg border p-3" aria-label={skill.name}>
  <div class="flex flex-wrap items-baseline gap-x-4 text-sm">
    <strong>{skill.name}</strong>
    <span>{setting.enabled ? "Enabled" : "Disabled"}</span>
    <span>{limitText(setting.roles, ALL_ROLES)}</span>
    <span>{limitText(setting.phaseKinds, ALL_PHASES)}</span>
  </div>
  <form {...form} class="flex flex-col gap-2 pt-2">
    <input {...form.fields.projectId.as("hidden", projectId)} />
    <input {...form.fields.name.as("hidden", skill.name)} />
    <FieldIssues issues={rootIssues(form.fields.allIssues())} />
    <label class="flex items-center gap-2 text-xs">
      <input {...form.fields.enabled.as("checkbox", setting.enabled)} />
      Enabled
    </label>
    <LimitPicker
      legend="Roles"
      options={SESSION_ROLES}
      selected={setting.roles}
      input={(option, checked) => form.fields.roles.as("checkbox", option, checked)}
    />
    <LimitPicker
      legend="Phases"
      options={PHASE_KINDS}
      selected={setting.phaseKinds}
      input={(option, checked) => form.fields.phaseKinds.as("checkbox", option, checked)}
    />
    <div>
      <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>
        Save<span class="sr-only"> {skill.name}</span>
      </Button>
    </div>
  </form>
</li>
