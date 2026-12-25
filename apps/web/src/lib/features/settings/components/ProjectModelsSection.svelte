<script lang="ts">
  import { PROJECT_MODES } from "@livespec/contracts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import { useProjectModels } from "../hooks/use-project-models.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const models = useProjectModels(() => view.project.id);
  const form = models.form;
</script>

<section class="flex flex-col gap-3" aria-labelledby="models-title">
  <h3 id="models-title" class="text-lg font-medium">Models</h3>
  <form {...form} class="flex max-w-md flex-col gap-2">
    <input {...form.fields.projectId.as("hidden", view.project.id)} />
    <input {...form.fields.expectedVersion.as("hidden", view.project.settingsVersion)} />
    <FieldIssues issues={rootIssues(form.fields.allIssues())} />
    <SettingsField label="Mode" issues={issuesFor(form.fields.allIssues(), "mode")}>
      {#snippet control(aria)}
        <select
          {...form.fields.mode.as("select", view.project.mode)}
          {...aria}
          defaultValue={view.project.mode}
          class="border-input bg-background h-8 rounded-lg border px-2 text-sm"
        >
          {#each PROJECT_MODES as mode (mode)}
            <option value={mode}>{mode}</option>
          {/each}
        </select>
      {/snippet}
    </SettingsField>
    <label class="flex items-center gap-2 text-sm">
      <input {...form.fields.frontier.as("checkbox", view.project.frontier)} />
      Allow frontier models
    </label>
    <p class="text-muted-foreground text-xs">Applies to sessions opened afterwards.</p>
    <div><Button type="submit" size="sm" disabled={form.pending > 0}>Save</Button></div>
  </form>
</section>
