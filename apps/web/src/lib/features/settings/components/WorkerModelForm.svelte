<script lang="ts">
  import { MODEL_TIERS } from "@livespec/contracts";
  import { untrack } from "svelte";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import { useModelForm } from "../hooks/use-model-form.svelte.ts";
  import type { ModelView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import ScoreFields from "./ScoreFields.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    model: ModelView;
    close: (model?: ModelView) => void;
  }

  let { model, close }: Props = $props();
  const opened = untrack(() => model);
  const { copy, form } = useModelForm(opened, () => close(opened));
  const fields = form.fields;
  const all = $derived(fields.allIssues());
  const name = `${opened.agentId}/${opened.modelId}`;
  const tier = copy.tier ?? "";
  const breaksCache = copy.breaksCache === null ? "" : copy.breaksCache ? "true" : "false";
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<form
  {...form}
  class="preflight flex max-w-md flex-col gap-3 rounded-lg border p-3"
  aria-label="Edit {name}"
>
  <h3 class="text-sm font-medium">Edit {name}</h3>
  <input {...fields.agentId.as("hidden", opened.agentId)} />
  <input {...fields.modelId.as("hidden", opened.modelId)} />
  <input {...fields.shown.as("hidden", JSON.stringify(copy))} />
  <FieldIssues issues={rootIssues(all)} />
  {#if form.result?.gone !== undefined}
    <p role="alert" class="text-destructive text-xs">{form.result.gone}</p>
  {/if}
  <label class="flex items-center gap-2 text-sm">
    <input {...fields.enabled.as("checkbox", copy.enabled)} />
    Enabled
  </label>
  <SettingsField label="Tier" issues={issuesFor(all, "tier")}>
    {#snippet control(aria)}
      <select {...fields.tier.as("select", tier)} {...aria} defaultValue={tier} class={inputClass}>
        <option value="">not set</option>
        {#each MODEL_TIERS as option (option)}
          <option value={option}>{option}</option>
        {/each}
      </select>
    {/snippet}
  </SettingsField>
  <SettingsField
    label="Session limit"
    note="Empty for no limit of its own."
    issues={issuesFor(all, "sessionLimit")}
  >
    {#snippet control(aria)}
      <input
        {...fields.sessionLimit.as("number", copy.sessionLimit ?? undefined)}
        {...aria}
        step="any"
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  <SettingsField label="Breaks cache" issues={issuesFor(all, "breaksCache")}>
    {#snippet control(aria)}
      <select
        {...fields.breaksCache.as("select", breaksCache)}
        {...aria}
        defaultValue={breaksCache}
        class={inputClass}
      >
        <option value="">not set</option>
        <option value="true">yes</option>
        <option value="false">no</option>
      </select>
    {/snippet}
  </SettingsField>
  <ScoreFields scores={fields.scores} values={copy.scores} issues={issuesFor(all, "scores")} />
  <div class="flex gap-2">
    <Button type="submit" size="sm" disabled={form.pending > 0}>Save</Button>
    <Button type="button" size="sm" variant="outline" onclick={() => close(opened)}>Cancel</Button>
  </div>
</form>
