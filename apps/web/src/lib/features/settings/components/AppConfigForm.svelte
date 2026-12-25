<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { CLEAR_DSN, SAVED_RESTART } from "../domain/copy.ts";
  import { boolText, dsnStatus, numberOf, sourceNote, textOf } from "../domain/format.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import type { AppConfigHook } from "../hooks/use-app-config.svelte.ts";
  import type { AppConfigFields } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    view: AppConfigFields;
    form: AppConfigHook["form"];
  }

  let { view, form }: Props = $props();
  const fields = $derived(form.fields);
  const all = $derived(fields.allIssues());
  const dsnNote = $derived(
    [dsnStatus(view._dsn), sourceNote(view._dsn)].filter((part) => part !== undefined).join(". "),
  );
  const inputClass =
    "border-input bg-background h-8 rounded-lg border px-2 text-sm disabled:opacity-60";
</script>

<form {...form} class="flex max-w-md flex-col gap-3">
  <FieldIssues issues={rootIssues(all)} />
  <SettingsField label="Telemetry DSN" note={dsnNote} issues={issuesFor(all, "_dsn")}>
    {#snippet control(aria)}
      <input
        {...fields._dsn.as("text")}
        {...aria}
        autocomplete="off"
        disabled={!view._dsn.editable}
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  {#if view._dsn.editable}
    <label class="flex items-center gap-2 text-xs">
      <input {...fields.clearDsn.as("checkbox")} />
      {CLEAR_DSN}
    </label>
  {/if}
  <SettingsField
    label="Environment"
    note={sourceNote(view.environment)}
    issues={issuesFor(all, "environment")}
  >
    {#snippet control(aria)}
      <input
        {...fields.environment.as("text", textOf(view.environment))}
        {...aria}
        disabled={!view.environment.editable}
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  <SettingsField
    label="Traces sample rate"
    note={sourceNote(view.tracesSampleRate)}
    issues={issuesFor(all, "tracesSampleRate")}
  >
    {#snippet control(aria)}
      <input
        {...fields.tracesSampleRate.as("number", numberOf(view.tracesSampleRate))}
        {...aria}
        step="any"
        disabled={!view.tracesSampleRate.editable}
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  <SettingsField label="Send logs" note={sourceNote(view.logs)} issues={issuesFor(all, "logs")}>
    {#snippet control(aria)}
      <select
        {...fields.logs.as("select", boolText(view.logs))}
        {...aria}
        defaultValue={boolText(view.logs)}
        disabled={!view.logs.editable}
        class={inputClass}
      >
        <option value="true">true</option>
        <option value="false">false</option>
      </select>
    {/snippet}
  </SettingsField>
  <SettingsField label="Log level" note={sourceNote(view.level)} issues={issuesFor(all, "level")}>
    {#snippet control(aria)}
      <select
        {...fields.level.as("select", textOf(view.level))}
        {...aria}
        defaultValue={textOf(view.level)}
        disabled={!view.level.editable}
        class={inputClass}
      >
        {#each ["debug", "info", "warn", "error"] as level (level)}
          <option value={level}>{level}</option>
        {/each}
      </select>
    {/snippet}
  </SettingsField>
  <div class="flex items-center gap-3">
    <Button type="submit" size="sm" disabled={form.pending > 0}>Save</Button>
    {#if form.result?.saved}<p role="status" class="text-sm">{SAVED_RESTART}</p>{/if}
  </div>
</form>
