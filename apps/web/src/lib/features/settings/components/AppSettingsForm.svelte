<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { RETENTION_OPTIONS, retentionValue } from "../domain/retention-options.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import { useAppSettingsLive } from "../hooks/use-app-settings-live.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  const app = useAppSettingsLive();
  const stored = $derived(await app.settings);
  const fields = $derived(app.fields);
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<section class="flex flex-col gap-3" aria-labelledby="app-settings-title">
  <h2 id="app-settings-title" class="text-lg font-medium">App settings</h2>
  <form {...app.form} class="flex max-w-md flex-col gap-3">
    <input {...fields.expectedVersion.as("hidden", app.expectedVersion ?? stored.version)} />
    <FieldIssues issues={rootIssues(fields.allIssues())} />
    <SettingsField label="Projects root" issues={issuesFor(fields.allIssues(), "projectsRoot")}>
      {#snippet control(aria)}
        <input
          {...fields.projectsRoot.as("text", stored.value.projectsRoot)}
          {...aria}
          class={inputClass}
        />
      {/snippet}
    </SettingsField>
    <SettingsField label="Total sessions" issues={issuesFor(fields.allIssues(), "totalSessions")}>
      {#snippet control(aria)}
        <input
          {...fields.totalSessions.as("number", stored.value.limits.totalSessions)}
          {...aria}
          class={inputClass}
        />
      {/snippet}
    </SettingsField>
    <SettingsField
      label="Shaping sessions"
      issues={issuesFor(fields.allIssues(), "shapingSessions")}
    >
      {#snippet control(aria)}
        <input
          {...fields.shapingSessions.as("number", stored.value.limits.shapingSessions)}
          {...aria}
          class={inputClass}
        />
      {/snippet}
    </SettingsField>
    <SettingsField
      label="Outbox retention"
      issues={issuesFor(fields.allIssues(), "outboxRetentionDays")}
    >
      {#snippet control(aria)}
        <select
          {...fields.outboxRetentionDays.as(
            "select",
            retentionValue(stored.value.outboxRetentionDays),
          )}
          {...aria}
          class={inputClass}
        >
          {#each RETENTION_OPTIONS as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      {/snippet}
    </SettingsField>
    <div><Button type="submit" size="sm">Save</Button></div>
  </form>
</section>
